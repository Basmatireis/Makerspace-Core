package inbox

import (
	"context"
	"fmt"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	inboxdb "github.com/Basmatireis/Makerspace-Core/backend/internal/inbox/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Service implements the signed-in account's inbox. Reading, marking and dismissing are always
// scoped to the principal's account by every query. The messages of announcements are in message.go.
type Service struct {
	pool    *pgxpool.Pool
	now     func() time.Time
	waiting WaitingDelivery
}

// WaitingDelivery delivers the notifications that waited for the polling person to open the application. It runs in
// the poll's transaction, after the presence was recorded, so the poll hands over what it creates.
type WaitingDelivery interface {
	DeliverWaiting(ctx context.Context, tx pgx.Tx, principal authorization.Principal, now time.Time) error
}

// WithWaitingDelivery lets the poll deliver waiting notifications.
func (s *Service) WithWaitingDelivery(waiting WaitingDelivery) *Service {
	s.waiting = waiting
	return s
}

// NewService builds the service.
func NewService(pool *pgxpool.Pool) *Service {
	return &Service{
		pool: pool,
		now:  func() time.Time { return time.Now().UTC() },
	}
}

func pageWindow(page, pageSize int) (int, int) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = defaultPageSize
	}
	return page, min(pageSize, maxPageSize)
}

// List returns the principal's own notifications, newest first.
func (s *Service) List(ctx context.Context, principal authorization.Principal, page, pageSize int) (Page, error) {
	// Expired notifications are removed by the privacy retention engine.
	page, pageSize = pageWindow(page, pageSize)
	queries := inboxdb.New(s.pool)
	now := s.now()
	rows, err := queries.ListOwnNotifications(ctx, inboxdb.ListOwnNotificationsParams{
		AccountID:  principal.AccountID,
		Now:        now,
		PageOffset: int32(min((page-1)*pageSize, 1<<30)), //nolint:gosec // bounded just above
		PageLimit:  int32(pageSize),                      //nolint:gosec // at most maxPageSize
	})
	if err != nil {
		return Page{}, fmt.Errorf("list notifications: %w", err)
	}
	total, err := queries.CountOwnNotifications(ctx, inboxdb.CountOwnNotificationsParams{
		AccountID: principal.AccountID, Now: now,
	})
	if err != nil {
		return Page{}, fmt.Errorf("count notifications: %w", err)
	}
	unread, err := queries.CountOwnUnreadNotifications(ctx, inboxdb.CountOwnUnreadNotificationsParams{
		AccountID: principal.AccountID, Now: now,
	})
	if err != nil {
		return Page{}, fmt.Errorf("count unread notifications: %w", err)
	}
	items := make([]Notification, 0, len(rows))
	for _, row := range rows {
		item := Notification{
			ID: row.ID, Kind: Kind(row.Kind), Level: Level(row.Level), Title: row.Title, Body: row.Body, Link: row.Link, CreatedAt: row.CreatedAt,
		}
		if row.ReadAt.Valid {
			readAt := row.ReadAt.Time.UTC()
			item.ReadAt = &readAt
		}
		items = append(items, item)
	}
	return Page{Items: items, Page: page, PageSize: pageSize, Total: total, UnreadCount: unread}, nil
}

// UnreadCount returns how many of the principal's notifications are unread.
func (s *Service) UnreadCount(ctx context.Context, principal authorization.Principal) (int64, error) {
	// Expired notifications are removed by the privacy retention engine.
	count, err := inboxdb.New(s.pool).CountOwnUnreadNotifications(ctx, inboxdb.CountOwnUnreadNotificationsParams{
		AccountID: principal.AccountID, Now: s.now(),
	})
	if err != nil {
		return 0, fmt.Errorf("count unread notifications: %w", err)
	}
	return count, nil
}

// Poll answers the periodic poll of the account's open, visible screen: it records that the account is online,
// hands over the notifications that were not shown yet (marking them delivered) and the banners and dialogs that
// must stay on screen, and counts the unread ones.
func (s *Service) Poll(ctx context.Context, principal authorization.Principal) (Poll, error) {
	now := s.now()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Poll{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	queries := inboxdb.New(tx)
	if err := queries.UpsertAccountPresence(ctx, inboxdb.UpsertAccountPresenceParams{
		AccountID: principal.AccountID, Now: now,
	}); err != nil {
		return Poll{}, fmt.Errorf("record presence: %w", err)
	}
	if device := principal.Device; device != nil {
		if err := queries.UpsertAccountDevicePresence(ctx, inboxdb.UpsertAccountDevicePresenceParams{
			AccountID: principal.AccountID, ManagedDeviceID: device.ID, Now: now,
		}); err != nil {
			return Poll{}, fmt.Errorf("record device presence: %w", err)
		}
	}
	if s.waiting != nil {
		if err := s.waiting.DeliverWaiting(ctx, tx, principal, now); err != nil {
			return Poll{}, fmt.Errorf("deliver waiting notifications: %w", err)
		}
	}
	fresh, err := queries.ClaimUndeliveredNotifications(ctx, inboxdb.ClaimUndeliveredNotificationsParams{
		Now: pgtype.Timestamptz{Time: now, Valid: true}, AccountID: principal.AccountID,
		ToastSince: now.Add(-toastFreshness), MaxRows: maxFresh,
	})
	if err != nil {
		return Poll{}, fmt.Errorf("claim undelivered notifications: %w", err)
	}
	pinned, err := queries.ListPinnedNotifications(ctx, inboxdb.ListPinnedNotificationsParams{
		AccountID: principal.AccountID, Now: now, MaxRows: maxPinned,
	})
	if err != nil {
		return Poll{}, fmt.Errorf("list pinned notifications: %w", err)
	}
	unread, err := queries.CountOwnUnreadNotifications(ctx, inboxdb.CountOwnUnreadNotificationsParams{
		AccountID: principal.AccountID, Now: now,
	})
	if err != nil {
		return Poll{}, fmt.Errorf("count unread notifications: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Poll{}, err
	}
	return Poll{UnreadCount: unread, Fresh: alerts(fresh), Pinned: alerts(pinned)}, nil
}

// alerts converts rows (newest first) into alerts, oldest first, so they appear in the order they happened.
func alerts(rows []inboxdb.InboxNotification) []Alert {
	result := make([]Alert, 0, len(rows))
	for i := len(rows) - 1; i >= 0; i-- {
		row := rows[i]
		alert := Alert{
			ID: row.ID, Appearance: Appearance(row.Appearance), Level: Level(row.Level), Title: row.Title, Body: row.Body,
			Link: row.Link, OnlyButtonCloses: row.OnlyButtonCloses, AllowLater: row.AllowLater, CreatedAt: row.CreatedAt,
			Button: AlertButton{Kind: row.ButtonKind, Label: row.ButtonLabel, Link: row.ButtonLink},
		}
		if row.ToastSeconds != nil {
			seconds := int(*row.ToastSeconds)
			alert.ToastSeconds = &seconds
		}
		result = append(result, alert)
	}
	return result
}

// MarkSeen records that a notification of the principal was on screen. Another account's notification is reported
// as not found, exactly like a missing one.
func (s *Service) MarkSeen(ctx context.Context, principal authorization.Principal, id uuid.UUID) error {
	affected, err := inboxdb.New(s.pool).MarkOwnNotificationSeen(ctx, inboxdb.MarkOwnNotificationSeenParams{
		Now: pgtype.Timestamptz{Time: s.now(), Valid: true}, NotificationID: id, AccountID: principal.AccountID,
	})
	if err != nil {
		return fmt.Errorf("mark notification seen: %w", err)
	}
	if affected == 0 {
		return apperror.NotFound
	}
	return nil
}

// Acknowledge records that the principal acknowledged a notification; it counts as read and seen too.
func (s *Service) Acknowledge(ctx context.Context, principal authorization.Principal, id uuid.UUID) error {
	affected, err := inboxdb.New(s.pool).AcknowledgeOwnNotification(ctx, inboxdb.AcknowledgeOwnNotificationParams{
		Now: pgtype.Timestamptz{Time: s.now(), Valid: true}, NotificationID: id, AccountID: principal.AccountID,
	})
	if err != nil {
		return fmt.Errorf("acknowledge notification: %w", err)
	}
	if affected == 0 {
		return apperror.NotFound
	}
	return nil
}

// Postpone hides a banner or dialog of the principal for PostponeFor; it stays unread.
func (s *Service) Postpone(ctx context.Context, principal authorization.Principal, id uuid.UUID) error {
	now := s.now()
	affected, err := inboxdb.New(s.pool).PostponeOwnNotification(ctx, inboxdb.PostponeOwnNotificationParams{
		Now: pgtype.Timestamptz{Time: now, Valid: true}, Until: pgtype.Timestamptz{Time: now.Add(PostponeFor), Valid: true},
		NotificationID: id, AccountID: principal.AccountID,
	})
	if err != nil {
		return fmt.Errorf("postpone notification: %w", err)
	}
	if affected == 0 {
		return apperror.NotFound
	}
	return nil
}

// MarkRead marks one of the principal's notifications as read. Another account's notification is
// reported as not found, exactly like a missing one.
func (s *Service) MarkRead(ctx context.Context, principal authorization.Principal, id uuid.UUID) error {
	affected, err := inboxdb.New(s.pool).MarkOwnNotificationRead(ctx, inboxdb.MarkOwnNotificationReadParams{
		Now:            pgtype.Timestamptz{Time: s.now(), Valid: true},
		NotificationID: id,
		AccountID:      principal.AccountID,
	})
	if err != nil {
		return fmt.Errorf("mark notification read: %w", err)
	}
	if affected == 0 {
		return apperror.NotFound
	}
	return nil
}

// MarkAllRead marks all of the principal's notifications as read.
func (s *Service) MarkAllRead(ctx context.Context, principal authorization.Principal) error {
	_, err := inboxdb.New(s.pool).MarkAllOwnNotificationsRead(ctx, inboxdb.MarkAllOwnNotificationsReadParams{
		Now:       pgtype.Timestamptz{Time: s.now(), Valid: true},
		AccountID: principal.AccountID,
	})
	if err != nil {
		return fmt.Errorf("mark all notifications read: %w", err)
	}
	return nil
}

// Dismiss hard-deletes the principal's copy of a notification. A system notification that nobody
// holds any more is deleted with it.
func (s *Service) Dismiss(ctx context.Context, principal authorization.Principal, id uuid.UUID) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	queries := inboxdb.New(tx)
	affected, err := queries.DeleteOwnRecipient(ctx, inboxdb.DeleteOwnRecipientParams{
		NotificationID: id, AccountID: principal.AccountID,
	})
	if err != nil {
		return fmt.Errorf("dismiss notification: %w", err)
	}
	if affected == 0 {
		return apperror.NotFound
	}
	if err := queries.DeleteOrphanedSystemNotification(ctx, id); err != nil {
		return fmt.Errorf("delete orphaned notification: %w", err)
	}
	return tx.Commit(ctx)
}
