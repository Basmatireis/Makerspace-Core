package printerconnectors

import (
	"context"
	"errors"
	"time"

	db "github.com/Basmatireis/Makerspace-Core/backend/internal/printerconnectors/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// mountedSpoolIsAnother reports whether a slot holds another spool than the mounted one, although nobody unmounted it:
// the printer read a tag that no spool carries, while the mounted spool has a tag of its own or is clearly another
// filament. A mounted spool without a tag that fits what was read may well be the one with the tag, so it stays the
// source; staff can link the tag or move the print.
func mountedSpoolIsAnother(
	ctx context.Context,
	q *db.Queries,
	run db.MachineRun,
	spoolID uuid.UUID,
	trayUUID, tagUID string,
	at time.Time,
) (bool, error) {
	mounted, err := q.GetMountedSpoolTraits(ctx, db.GetMountedSpoolTraitsParams{ID: spoolID, At: at})
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil || mounted.Tagged {
		return mounted.Tagged, err
	}
	read, err := findTagEvidence(ctx, q, run.MachineID, trayUUID, tagUID, at)
	if err != nil {
		return false, err
	}
	return !reportTypeMatches(read.materialType, mounted.MaterialTypeName, mounted.MaterialTypeCode) ||
		colorsClearlyDiffer(mounted.ColorHex, read.colorHex), nil
}
