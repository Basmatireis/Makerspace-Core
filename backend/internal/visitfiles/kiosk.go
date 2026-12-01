package visitfiles

import (
	"context"
	"errors"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/manageddevices"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	visitfilesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/visitfiles/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// CreateLink creates the phone upload link of an open visit at a kiosk with visitor uploads. Tapping the name is
// enough: the link only lets files reach the visit, and the kiosk lists them.
func (s *Service) CreateLink(
	ctx context.Context,
	device manageddevices.DeviceContext,
	visitID uuid.UUID,
	requestID *uuid.UUID,
) (Link, error) {
	token, err := newLinkToken()
	if err != nil {
		return Link{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Link{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := visitfilesdb.New(tx)
	limits, err := s.kioskLimits(ctx, q, device.ID)
	if err != nil {
		return Link{}, err
	}
	if _, err = q.LockOpenVisit(ctx, visitID); errors.Is(err, pgx.ErrNoRows) {
		return Link{}, apperror.NotFound
	} else if err != nil {
		return Link{}, err
	}
	now := s.now()
	link, err := q.CreateUploadLink(ctx, visitfilesdb.CreateUploadLinkParams{
		ID: ids.New(), VisitID: visitID, ManagedDeviceID: device.ID, TokenDigest: security.DigestToken(token),
		CreatedAt: now, ExpiresAt: now.Add(LinkLifetime),
	})
	if err != nil {
		return Link{}, err
	}
	deviceID := device.ID
	if err = audit.Write(ctx, tx, audit.Event{
		ActorType: audit.ActorDevice, ActorDeviceID: &deviceID, Action: "visit_upload_link.created",
		ResourceType: "visit_upload_link", ResourceID: &link.ID, RequestID: requestID,
	}); err != nil {
		return Link{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Link{}, err
	}
	return Link{ID: link.ID, URL: s.linkURL(token), ExpiresAt: link.ExpiresAt, Limits: limits}, nil
}

func (s *Service) linkURL(token string) string {
	base := "http://localhost:5173"
	if s.baseURL != nil {
		base = s.baseURL.Scheme + "://" + s.baseURL.Host
	}
	return base + PhonePath + token
}

// linkIDStrings checks the upload links an upload screen names and converts them for the queries.
func linkIDStrings(linkIDs []uuid.UUID) ([]string, error) {
	if len(linkIDs) == 0 || len(linkIDs) > MaxScreenLinks {
		return nil, apperror.InvalidField("linkId must name 1 to 20 upload links")
	}
	result := make([]string, 0, len(linkIDs))
	for _, id := range linkIDs {
		if id == uuid.Nil {
			return nil, apperror.InvalidField("linkId must be valid")
		}
		result = append(result, id.String())
	}
	return result, nil
}

// ListForKiosk lists the files that reached an open visit through the named links of this kiosk: the links its upload
// screen created while it is open. Files of earlier links stay hidden, so tapping a name reveals nobody's files.
func (s *Service) ListForKiosk(
	ctx context.Context,
	device manageddevices.DeviceContext,
	visitID uuid.UUID,
	linkIDs []uuid.UUID,
) ([]KioskFile, Limits, error) {
	links, err := linkIDStrings(linkIDs)
	if err != nil {
		return nil, Limits{}, err
	}
	q := visitfilesdb.New(s.pool)
	limits, err := s.kioskLimits(ctx, q, device.ID)
	if err != nil {
		return nil, Limits{}, err
	}
	if _, err = q.GetOpenVisit(ctx, visitID); errors.Is(err, pgx.ErrNoRows) {
		return nil, Limits{}, apperror.NotFound
	} else if err != nil {
		return nil, Limits{}, err
	}
	rows, err := q.ListKioskLinkFiles(ctx, visitfilesdb.ListKioskLinkFilesParams{
		VisitID: &visitID, ManagedDeviceID: device.ID, LinkIds: links,
	})
	if err != nil {
		return nil, Limits{}, err
	}
	result := make([]KioskFile, 0, len(rows))
	for _, row := range rows {
		result = append(result, KioskFile{
			ID: row.ID, FileName: row.OriginalFilename, SizeBytes: row.SizeBytes, UploadedAt: row.CreatedAt,
			Source: SourcePhone,
		})
	}
	return result, limits, nil
}

// RemoveAtKiosk deletes one file that reached an open visit through one of the named links of this kiosk. The blob is
// queued for the maintenance loop.
func (s *Service) RemoveAtKiosk(
	ctx context.Context,
	device manageddevices.DeviceContext,
	visitID, fileID uuid.UUID,
	linkIDs []uuid.UUID,
	requestID *uuid.UUID,
) error {
	links, err := linkIDStrings(linkIDs)
	if err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := visitfilesdb.New(tx)
	if _, err = s.kioskLimits(ctx, q, device.ID); err != nil {
		return err
	}
	if _, err = q.LockOpenVisit(ctx, visitID); errors.Is(err, pgx.ErrNoRows) {
		return apperror.NotFound
	} else if err != nil {
		return err
	}
	deviceID := device.ID
	deleted, err := q.DeleteKioskLinkFile(ctx, visitfilesdb.DeleteKioskLinkFileParams{
		ID: fileID, VisitID: &visitID, ManagedDeviceID: deviceID, LinkIds: links,
	})
	if err != nil {
		return err
	}
	if deleted != 1 {
		return apperror.NotFound
	}
	if err = audit.Write(ctx, tx, audit.Event{
		ActorType: audit.ActorDevice, ActorDeviceID: &deviceID, Action: "visit_file.removed",
		ResourceType: "visit_file", ResourceID: &fileID, RequestID: requestID,
	}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
