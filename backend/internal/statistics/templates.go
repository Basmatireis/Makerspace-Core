package statistics

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	statisticsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/statistics/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const maxTemplates = 100

// Template is a saved report. Document is what the contract calls a StatisticsReportDocument; the server only keeps it.
type Template struct {
	ID        uuid.UUID
	Name      string
	Document  json.RawMessage
	Version   int64
	UpdatedAt time.Time
}

func templateOf(row statisticsdb.StatisticsReportTemplate) Template {
	return Template{ID: row.ID, Name: row.Name, Document: row.Document, Version: row.Version, UpdatedAt: row.UpdatedAt}
}

// Templates lists the saved reports by name.
func (s *Service) Templates(ctx context.Context, p authorization.Principal) ([]Template, error) {
	if !p.Has(authorization.StatisticsRead) {
		return nil, apperror.PermissionDenied
	}
	rows, err := statisticsdb.New(s.pool).ListReportTemplates(ctx)
	if err != nil {
		return nil, err
	}
	items := make([]Template, 0, len(rows))
	for _, row := range rows {
		items = append(items, templateOf(row))
	}
	return items, nil
}

// change runs a mutation of a template with its audit event in one transaction.
func (s *Service) change(
	ctx context.Context, p authorization.Principal, requestID *uuid.UUID, id uuid.UUID, action string,
	run func(q *statisticsdb.Queries) (statisticsdb.StatisticsReportTemplate, []string, error),
) (Template, error) {
	if !p.Has(authorization.StatisticsReportsManage) {
		return Template{}, apperror.PermissionDenied
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Template{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	row, fields, err := run(statisticsdb.New(tx))
	if err != nil {
		return Template{}, err
	}
	if err := audit.Write(ctx, tx, audit.Event{
		ActorAccountID: &p.AccountID, Action: action, ResourceType: "statistics_report_template", ResourceID: &id,
		RequestID: requestID, ChangedFields: fields,
	}); err != nil {
		return Template{}, err
	}
	return templateOf(row), tx.Commit(ctx)
}

func cleanName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", apperror.InvalidField("name")
	}
	return name, nil
}

// CreateTemplate saves a report as a new template.
func (s *Service) CreateTemplate(
	ctx context.Context, p authorization.Principal, requestID *uuid.UUID, name string, document json.RawMessage,
) (Template, error) {
	id := ids.New()
	return s.change(ctx, p, requestID, id, "statistics_report_template.created",
		func(q *statisticsdb.Queries) (statisticsdb.StatisticsReportTemplate, []string, error) {
			var none statisticsdb.StatisticsReportTemplate
			name, err := cleanName(name)
			if err != nil {
				return none, nil, err
			}
			if err := q.LockReportTemplates(ctx); err != nil {
				return none, nil, err
			}
			count, err := q.CountReportTemplates(ctx)
			if err != nil {
				return none, nil, err
			}
			if count >= maxTemplates {
				return none, nil, apperror.Conflicting("template_limit", "There are already 100 report templates; delete one first.")
			}
			row, err := q.CreateReportTemplate(ctx, statisticsdb.CreateReportTemplateParams{ID: id, Name: name, Document: document})
			return row, []string{"name", "document"}, err
		})
}

func locked(ctx context.Context, q *statisticsdb.Queries, id uuid.UUID, version int64) (statisticsdb.StatisticsReportTemplate, error) {
	row, err := q.LockReportTemplate(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return row, apperror.NotFound
	}
	if err == nil && row.Version != version {
		return row, apperror.StaleWrite
	}
	return row, err
}

// UpdateTemplate changes the name and the content of a template.
func (s *Service) UpdateTemplate(
	ctx context.Context, p authorization.Principal, requestID *uuid.UUID, id uuid.UUID, version int64, name string, document json.RawMessage,
) (Template, error) {
	return s.change(ctx, p, requestID, id, "statistics_report_template.updated",
		func(q *statisticsdb.Queries) (statisticsdb.StatisticsReportTemplate, []string, error) {
			var none statisticsdb.StatisticsReportTemplate
			name, err := cleanName(name)
			if err != nil {
				return none, nil, err
			}
			if _, err := locked(ctx, q, id, version); err != nil {
				return none, nil, err
			}
			row, err := q.UpdateReportTemplate(ctx, statisticsdb.UpdateReportTemplateParams{ID: id, Name: name, Document: document})
			return row, []string{"name", "document"}, err
		})
}

// DeleteTemplate deletes a template for everybody.
func (s *Service) DeleteTemplate(
	ctx context.Context, p authorization.Principal, requestID *uuid.UUID, id uuid.UUID, version int64,
) error {
	_, err := s.change(ctx, p, requestID, id, "statistics_report_template.deleted",
		func(q *statisticsdb.Queries) (statisticsdb.StatisticsReportTemplate, []string, error) {
			row, err := locked(ctx, q, id, version)
			if err != nil {
				return row, nil, err
			}
			return row, nil, q.DeleteReportTemplate(ctx, id)
		})
	return err
}
