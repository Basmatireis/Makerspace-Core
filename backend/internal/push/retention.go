package push

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/privacy"
	pushdb "github.com/Basmatireis/Makerspace-Core/backend/internal/push/db"
)

// SubscriptionRetention deletes browsers in which nobody opened the application since the cutoff.
func SubscriptionRetention() privacy.RetentionHandler {
	return privacy.HandlerFunc(func(ctx context.Context, tx pgx.Tx, action privacy.Action, cutoff time.Time, _ int32) (int64, error) {
		if action != privacy.ActionDelete {
			return 0, privacy.ErrActionUnsupported
		}
		return pushdb.New(tx).DeleteSubscriptionsUnusedSince(ctx, cutoff)
	})
}
