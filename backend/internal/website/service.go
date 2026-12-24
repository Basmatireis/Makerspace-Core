// Package website owns the content of the public website and what the website may show of the inventory and the
// machines. Everything a visitor of the website gets comes from the Public* methods, which never return names of
// people, quantities, prices, storage locations or jobs.
package website

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Service implements the website use cases. Every staff method checks its permission; mutations write their audit event
// in the same transaction.
type Service struct {
	pool  *pgxpool.Pool
	files *files.Service
	now   func() time.Time
	// location decides which day it is in the makerspace; UTC unless WithLocation sets it.
	location *time.Location
	// endSessions is set by WithSessionEnder.
	endSessions SessionEnder
}

// NewService builds the service.
func NewService(pool *pgxpool.Pool, fileService *files.Service) *Service {
	return &Service{
		pool: pool, files: fileService, now: func() time.Time { return time.Now().UTC() }, location: time.UTC,
		endSessions: func(context.Context, pgx.Tx, string) error { return nil },
	}
}

// WithLocation sets the time zone of the makerspace.
func (s *Service) WithLocation(location *time.Location) *Service {
	s.location = location
	return s
}

// Reference names one entity that blocks a deletion.
type Reference struct {
	Kind, Name string
	ID         uuid.UUID
}

func requireRead(principal authorization.Principal) error {
	if !principal.Has(authorization.WebsiteRead) {
		return apperror.PermissionDenied
	}
	return nil
}

// requireManage checks the right to edit; live says whether the change reaches the public website, which also needs the
// right to publish.
func requireManage(principal authorization.Principal, live bool) error {
	if !principal.Has(authorization.WebsiteManage) || (live && !principal.Has(authorization.WebsitePublish)) {
		return apperror.PermissionDenied
	}
	return nil
}

func validation(format string, args ...any) error {
	return apperror.New(http.StatusUnprocessableEntity, "validation_failed", fmt.Sprintf(format, args...))
}

func inUse(what string, references []Reference) error {
	listed := make([]map[string]any, 0, len(references))
	for _, reference := range references {
		listed = append(listed, map[string]any{
			"kind": reference.Kind, "id": reference.ID.String(), "name": reference.Name,
		})
	}
	result := apperror.New(http.StatusConflict, "website_in_use", what+" is still in use")
	result.Details["references"] = listed
	return result
}

// databaseError turns the constraint violations a request can cause into answers: a taken slug or name, and a referenced
// image, colour, group or machine that does not exist (any more).
func databaseError(err error) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return err
	}
	switch pgErr.Code {
	case "23505":
		if pgErr.ConstraintName == "website_device_machines_pkey" {
			return validation("a machine can belong to one device only")
		}
		return apperror.Conflict
	case "23503":
		return validation("a chosen image, colour, group or machine does not exist")
	case "23514":
		return validation("a value is not allowed")
	}
	return err
}

// change runs a mutation and its audit event in one transaction.
func (s *Service) change(
	ctx context.Context,
	principal authorization.Principal,
	requestID *uuid.UUID,
	run func(tx pgx.Tx) (audit.Event, error),
) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	event, err := run(tx)
	if err != nil {
		return databaseError(err)
	}
	if err := writeAudit(ctx, tx, principal, requestID, event); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func writeAudit(
	ctx context.Context,
	tx pgx.Tx,
	principal authorization.Principal,
	requestID *uuid.UUID,
	event audit.Event,
) error {
	actor := principal.AccountID
	event.ActorAccountID, event.RequestID = &actor, requestID
	return audit.Write(ctx, tx, event)
}

func auditEvent(action, resource string, id uuid.UUID, fields ...string) audit.Event {
	return audit.Event{Action: action, ResourceType: resource, ResourceID: &id, ChangedFields: fields}
}

// notFound maps a missing row to 404.
func notFound(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.NotFound
	}
	return err
}

// staleOr explains an UPDATE with an expected version that matched no row: the row has another version (409) or does not
// exist (404), which lookup says.
func staleOr(lookup error) error {
	if lookup != nil {
		return notFound(lookup)
	}
	return apperror.StaleWrite
}

func fromPgTime(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	moment := value.Time.UTC()
	return &moment
}

func pgTime(value *time.Time) pgtype.Timestamptz {
	if value == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: value.UTC(), Valid: true}
}
