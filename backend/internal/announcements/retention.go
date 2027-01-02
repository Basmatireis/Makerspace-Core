package announcements

import (
	"context"
	"time"

	announcementsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/announcements/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/audit"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/privacy"
	"github.com/jackc/pgx/v5"
)

// Retention deletes announcements that ended before the cutoff, audited one by one.
func Retention() privacy.RetentionHandler {
	return privacy.HandlerFunc(func(ctx context.Context, tx pgx.Tx, action privacy.Action, cutoff time.Time, _ int32) (int64, error) {
		if action != privacy.ActionDelete {
			return 0, privacy.ErrActionUnsupported
		}
		deleted, err := announcementsdb.New(tx).DeleteAnnouncementsEndedBefore(ctx, cutoff)
		if err != nil {
			return 0, err
		}
		for index := range deleted {
			if err := audit.Write(ctx, tx, audit.Event{
				ActorType: "system", Source: "system", Action: "announcement.expired", ResourceType: "announcement", ResourceID: &deleted[index],
			}); err != nil {
				return 0, err
			}
		}
		return int64(len(deleted)), nil
	})
}
