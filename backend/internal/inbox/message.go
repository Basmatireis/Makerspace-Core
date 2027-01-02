package inbox

import (
	"context"
	"fmt"
	"net/http"
	"time"

	inboxdb "github.com/Basmatireis/Makerspace-Core/backend/internal/inbox/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Message is what an announcement shows in the app. The caller has checked who may send it.
type Message struct {
	Title, Body string
	Link        *string
	Appearance  Appearance
	Level       Level
	AllowLater  bool
	// ExpiresAt nil keeps the message as long as Retention allows.
	ExpiresAt *time.Time
}

func (m Message) expiry(from time.Time) time.Time {
	latest := from.Add(Retention)
	if m.ExpiresAt == nil || m.ExpiresAt.After(latest) {
		return latest
	}
	return *m.ExpiresAt
}

// ErrNoRecipients says that nobody with an active account holds the chosen roles.
var ErrNoRecipients = apperror.New(
	http.StatusUnprocessableEntity, "no_recipients", "Nobody with an active account holds the chosen roles.",
)

func recipientsOf(ctx context.Context, q *inboxdb.Queries, roleIDs []uuid.UUID) ([]uuid.UUID, error) {
	recipients, err := q.ListEnabledAccountIDsByRoles(ctx, uuidTexts(roleIDs))
	if err != nil {
		return nil, fmt.Errorf("resolve recipients: %w", err)
	}
	if len(recipients) == 0 {
		return nil, ErrNoRecipients
	}
	return recipients, nil
}

// SendMessage writes a message to the active accounts of the people who hold any of the roles right now. The recipients
// are a snapshot; who wrote it is not stored.
func SendMessage(
	ctx context.Context,
	tx pgx.Tx,
	message Message,
	roleIDs []uuid.UUID,
	now time.Time,
) (uuid.UUID, error) {
	q := inboxdb.New(tx)
	recipients, err := recipientsOf(ctx, q, roleIDs)
	if err != nil {
		return uuid.Nil, err
	}
	id := ids.New()
	if err := q.InsertMessage(ctx, inboxdb.InsertMessageParams{
		ID: id, Title: message.Title, Body: message.Body, Link: message.Link, CreatedAt: now,
		ExpiresAt: message.expiry(now), Appearance: string(message.Appearance), Level: string(message.Level),
		AllowLater: message.AllowLater,
	}); err != nil {
		return uuid.Nil, fmt.Errorf("insert message: %w", err)
	}
	if _, err := q.InsertRecipients(ctx, inboxdb.InsertRecipientsParams{
		NotificationID: id, AccountIds: uuidTexts(recipients),
	}); err != nil {
		return uuid.Nil, fmt.Errorf("insert recipients: %w", err)
	}
	return id, nil
}

// ChangeMessage changes a message for every recipient, including those who already read it.
func ChangeMessage(ctx context.Context, tx pgx.Tx, id uuid.UUID, message Message, now time.Time) error {
	if err := inboxdb.New(tx).UpdateMessage(ctx, inboxdb.UpdateMessageParams{
		ID: id, Title: message.Title, Body: message.Body, Link: message.Link, Appearance: string(message.Appearance),
		Level: string(message.Level), AllowLater: message.AllowLater, ExpiresAt: message.expiry(now),
	}); err != nil {
		return fmt.Errorf("update message: %w", err)
	}
	return nil
}

// ReaddressMessage takes a message from everybody who holds none of the roles and gives it to the people who hold one of
// the added ones. Who dismissed it as a holder of a role it already had does not get it again.
func ReaddressMessage(ctx context.Context, tx pgx.Tx, id uuid.UUID, roleIDs, added []uuid.UUID) error {
	q := inboxdb.New(tx)
	recipients, err := recipientsOf(ctx, q, roleIDs)
	if err != nil {
		return err
	}
	if err := q.DeleteOtherRecipients(ctx, inboxdb.DeleteOtherRecipientsParams{
		NotificationID: id, AccountIds: uuidTexts(recipients),
	}); err != nil {
		return fmt.Errorf("remove recipients: %w", err)
	}
	if len(added) == 0 {
		return nil
	}
	fresh, err := q.ListEnabledAccountIDsByRoles(ctx, uuidTexts(added))
	if err != nil {
		return fmt.Errorf("resolve recipients: %w", err)
	}
	if _, err := q.InsertRecipients(ctx, inboxdb.InsertRecipientsParams{
		NotificationID: id, AccountIds: uuidTexts(fresh),
	}); err != nil {
		return fmt.Errorf("insert recipients: %w", err)
	}
	return nil
}

// RetractMessage deletes a message with every recipient's copy, read or not.
func RetractMessage(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	if err := inboxdb.New(tx).DeleteMessage(ctx, id); err != nil {
		return fmt.Errorf("retract message: %w", err)
	}
	return nil
}
