package push

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	pushdb "github.com/Basmatireis/Makerspace-Core/backend/internal/push/db"
)

const (
	// DeliveryInterval is how often the delivery job looks for queued messages.
	DeliveryInterval = 5 * time.Second
	// deliveryBudget ends a pass: jobs run one at a time, so a slow push service must not hold up the others.
	deliveryBudget  = 20 * time.Second
	deliveryWorkers = 10
	requestTimeout  = 5 * time.Second
	// deliveryBatch is what fits into the budget when every request times out, so that no message loses an attempt
	// it never got.
	deliveryBatch = deliveryWorkers * int32(deliveryBudget/requestTimeout)
	// lease keeps a claimed message from being taken again while a pass sends it.
	lease       = time.Minute
	maxAttempts = 5
	// maxAge drops a message that could not be handed over within a day, and tells the push service to do the same
	// while the device is off.
	maxAge = 24 * time.Hour
	// maxBodyRunes keeps the encrypted message below the 4 KB push services accept; phones show far less.
	maxBodyRunes = 500
	// OpenPath is the page that marks the notification read before it goes on to the link.
	OpenPath = "/open-notification"
)

func newClient() *http.Client {
	return &http.Client{
		Timeout: requestTimeout,
		// Only the known push services are called, never where one of them might point to.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

// message is the declarative web push format: Safari shows it by itself, and the service worker of the application
// (frontend/public/push-sw.js) shows the same fields in every other browser.
type message struct {
	WebPush      int                 `json:"web_push"`
	Notification messageNotification `json:"notification"`
}

type messageNotification struct {
	Title    string `json:"title"`
	Body     string `json:"body,omitempty"`
	Navigate string `json:"navigate"`
}

// declarativeWebPush is the fixed value (RFC 8030) that marks the format.
const declarativeWebPush = 8030

// HasDue says whether a message waits to be sent.
func (s *Service) HasDue(ctx context.Context) (bool, error) {
	if s.keyring == nil {
		return false, nil
	}
	return pushdb.New(s.pool).HasDueOutbox(ctx, s.now())
}

// Deliver hands due messages to the push services and returns how many they took. A browser its push service no longer
// knows is forgotten; other failures are retried with growing delays. Endpoints and texts are never logged.
func (s *Service) Deliver(ctx context.Context) (int, error) {
	if s.keyring == nil {
		return 0, nil
	}
	queries := pushdb.New(s.pool)
	now := s.now()
	if _, err := queries.DeleteOutboxCreatedBefore(ctx, now.Add(-maxAge)); err != nil {
		return 0, fmt.Errorf("drop stale push messages: %w", err)
	}
	keys, err := s.keys(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, fmt.Errorf("read push keys: %w", err)
	}
	claimed, err := queries.ClaimDueOutbox(ctx, pushdb.ClaimDueOutboxParams{
		Now: now, LeaseUntil: now.Add(lease), BatchLimit: deliveryBatch,
	})
	if err != nil {
		return 0, fmt.Errorf("claim push messages: %w", err)
	}
	statuses := s.sendAll(ctx, keys, claimed)
	sent := 0
	for index, item := range claimed {
		switch status := statuses[index]; {
		case status >= 200 && status < 300:
			sent++
			err = queries.DeleteOutbox(ctx, item.ID)
		case status == http.StatusNotFound || status == http.StatusGone:
			err = queries.DeleteSubscription(ctx, item.SubscriptionID)
		case status == http.StatusRequestEntityTooLarge || item.Attempts >= maxAttempts:
			slog.WarnContext(ctx, "push message given up", "status", status, "attempts", item.Attempts)
			err = queries.DeleteOutbox(ctx, item.ID)
		default:
			err = queries.DeferOutbox(ctx, pushdb.DeferOutboxParams{
				ID: item.ID, NextAttemptAt: now.Add(time.Duration(item.Attempts*item.Attempts) * time.Minute),
			})
		}
		if err != nil {
			return sent, fmt.Errorf("finish push message: %w", err)
		}
	}
	return sent, nil
}

// sendAll sends the messages side by side and returns the push services' answers, 0 where there was none.
func (s *Service) sendAll(ctx context.Context, keys keyPair, items []pushdb.ClaimDueOutboxRow) []int {
	ctx, cancel := context.WithTimeout(ctx, deliveryBudget)
	defer cancel()
	statuses := make([]int, len(items))
	next := make(chan int)
	var workers sync.WaitGroup
	for range min(deliveryWorkers, len(items)) {
		workers.Go(func() {
			for index := range next {
				statuses[index] = s.send(ctx, keys, items[index])
			}
		})
	}
	for index := range items {
		next <- index
	}
	close(next)
	workers.Wait()
	return statuses
}

func (s *Service) send(ctx context.Context, keys keyPair, item pushdb.ClaimDueOutboxRow) int {
	payload, err := json.Marshal(message{WebPush: declarativeWebPush, Notification: messageNotification{
		Title: item.Title, Body: shorten(item.Body, maxBodyRunes),
		Navigate: s.address(item.Link, item.NotificationID),
	}})
	if err != nil || !allowedEndpoint(item.Endpoint) {
		return 0
	}
	response, err := webpush.SendNotificationWithContext(ctx, payload, &webpush.Subscription{
		Endpoint: item.Endpoint, Keys: webpush.Keys{P256dh: item.P256dh, Auth: item.AuthSecret},
	}, &webpush.Options{
		HTTPClient: s.client, Subscriber: s.baseURL, TTL: int(maxAge / time.Second), Urgency: webpush.UrgencyHigh,
		VAPIDPublicKey: keys.public, VAPIDPrivateKey: keys.private,
	})
	if err != nil {
		return 0
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
	_ = response.Body.Close()
	return response.StatusCode
}

// address is what a tap on the message opens. With an in-app notification of the same firing it goes through the page
// that marks that one read, which also stops an e-mail that would follow an unread one.
func (s *Service) address(link *string, notificationID uuid.UUID) string {
	target := "/dashboard"
	if link != nil && *link != "" {
		target = *link
	}
	if !strings.HasPrefix(target, "/") {
		return target
	}
	if notificationID == uuid.Nil {
		return s.baseURL + target
	}
	return s.baseURL + OpenPath + "?" + url.Values{"id": {notificationID.String()}, "to": {target}}.Encode()
}

func shorten(text string, limit int) string {
	if utf8.RuneCountInString(text) <= limit {
		return text
	}
	return strings.TrimSpace(string([]rune(text)[:limit-1])) + "…"
}
