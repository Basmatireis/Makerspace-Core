package announcements

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	announcementsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/announcements/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/inbox"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// DeliveryInterval is how often planned announcements are checked for the app.
const DeliveryInterval = time.Minute

// both puts the German and the English text into one body, for the places that show a single text: the app and the
// entrance tablet.
func both(title Text, text *Text) (string, string) {
	var parts []string
	if text != nil {
		parts = append(parts, text.De)
	}
	english := []string{}
	if title.En != nil {
		english = append(english, *title.En)
	}
	if text != nil && text.En != nil {
		english = append(english, *text.En)
	}
	if len(english) > 0 {
		parts = append(parts, strings.Join(english, "\n"))
	}
	body := strings.Join(parts, "\n\n")
	if utf8.RuneCountInString(body) > inbox.MaxBodyLength {
		body = strings.TrimSpace(string([]rune(body)[:inbox.MaxBodyLength-1])) + "…"
	}
	return title.De, body
}

// levelOf is the severity of a tone in the app and on the entrance tablet, which have no neutral one.
func levelOf(tone string) inbox.Level {
	switch tone {
	case "warning":
		return "warning"
	case "critical":
		return "error"
	default:
		return "info"
	}
}

// syncApp brings the app in line with an announcement that was written, changed or stopped: it sends the message once,
// changes the one that was sent, gives it to other roles than before or takes it back. sender is nil for a planned
// announcement that sends itself, which its author was charged for when they planned it.
func (s *Service) syncApp(
	ctx context.Context,
	tx pgx.Tx,
	id uuid.UUID,
	content Content,
	startsAt time.Time,
	sender *uuid.UUID,
	before *OnApp,
) error {
	q := announcementsdb.New(tx)
	row, err := q.LockAnnouncement(ctx, id)
	if err != nil {
		return err
	}
	now := s.now()
	charge := func() error {
		if sender != nil && !s.appSends.Take(sender.String(), now) {
			return apperror.RateLimited("notification_rate_limited", "Too many messages sent to the app; try again later.", appSendWindow)
		}
		return nil
	}
	var added []uuid.UUID
	if content.App != nil {
		for _, role := range content.App.RoleIDs {
			if before == nil || !slices.Contains(before.RoleIDs, role) {
				added = append(added, role)
			}
		}
	}
	wanted := content.App != nil && !startsAt.After(now) && (content.EndsAt == nil || content.EndsAt.After(now))
	if !wanted {
		if content.App != nil && startsAt.After(now) && (len(added) > 0 || row.AppSentAt.Valid) {
			if err := charge(); err != nil {
				return err
			}
		}
		if row.InboxNotificationID != nil {
			if err := inbox.RetractMessage(ctx, tx, *row.InboxNotificationID); err != nil {
				return err
			}
		}
		return q.SetAnnouncementSent(ctx, announcementsdb.SetAnnouncementSentParams{ID: id})
	}
	title, body := both(content.Title, content.Text)
	message := inbox.Message{
		Title: title, Body: body, Link: content.LinkURL, Appearance: inbox.Appearance(content.App.Style),
		Level: levelOf(content.Tone), AllowLater: row.AppAllowLater, ExpiresAt: content.EndsAt,
	}
	switch {
	case row.InboxNotificationID != nil:
		if err := inbox.ChangeMessage(ctx, tx, *row.InboxNotificationID, message, now); err != nil {
			return err
		}
		if before != nil && slices.Equal(before.RoleIDs, content.App.RoleIDs) {
			return nil
		}
		return inbox.ReaddressMessage(ctx, tx, *row.InboxNotificationID, content.App.RoleIDs, added)
	case row.AppSentAt.Valid && len(added) == 0:
		// It was sent and the app has deleted it since, or nobody held the roles: nobody gets it twice.
		return nil
	}
	recipients := content.App.RoleIDs
	if row.AppSentAt.Valid {
		recipients = added
	}
	if err := charge(); err != nil {
		return err
	}
	sent, err := inbox.SendMessage(ctx, tx, message, recipients, now)
	if err != nil {
		if sender != nil {
			s.appSends.Refund(sender.String(), now)
		}
		return err
	}
	return q.SetAnnouncementSent(ctx, announcementsdb.SetAnnouncementSentParams{ID: id, SentAt: pgTime(&now), NotificationID: &sent})
}

// DeliverPlanned sends the planned announcements whose time has come to the app and returns how many it sent.
func (s *Service) DeliverPlanned(ctx context.Context) (int, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := announcementsdb.New(tx)
	now := s.now()
	due, err := q.ListDueAppAnnouncements(ctx, now)
	if err != nil {
		return 0, err
	}
	count := 0
	for _, row := range due {
		items, err := q.ListAnnouncements(ctx, &row.ID)
		if err != nil || len(items) != 1 {
			return 0, errors.Join(errors.New("read planned announcement"), err)
		}
		roles, err := parseIDs(items[0].RoleIds)
		if err != nil {
			return 0, err
		}
		item, err := fromRow(row, nil, roles)
		if err != nil {
			return 0, err
		}
		err = s.syncApp(ctx, tx, row.ID, item.Content, item.StartsAt, nil, nil)
		if errors.Is(err, inbox.ErrNoRecipients) {
			// Nobody holds the roles any more; it counts as sent, to nobody.
			err = q.SetAnnouncementSent(ctx, announcementsdb.SetAnnouncementSentParams{ID: row.ID, SentAt: pgTime(&now)})
		} else if err == nil {
			count++
		}
		if err != nil {
			return 0, err
		}
	}
	return count, tx.Commit(ctx)
}
