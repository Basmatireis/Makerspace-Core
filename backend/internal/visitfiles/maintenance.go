package visitfiles

import (
	"context"
	"fmt"

	visitfilesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/visitfiles/db"
)

// MaintenanceResult counts what one maintenance pass removed.
type MaintenanceResult struct {
	ExpiredLinks  int64
	OrphanedFiles int64
}

// Maintain deletes upload links that expired more than ExpiredLinkRetention ago and the files whose visit was removed
// without a check-out. Their blobs are queued in file_blob_deletions, which the run recordings maintenance drains.
func (s *Service) Maintain(ctx context.Context) (MaintenanceResult, error) {
	var result MaintenanceResult
	q := visitfilesdb.New(s.pool)
	expired, err := q.DeleteExpiredUploadLinks(ctx, s.now().Add(-ExpiredLinkRetention))
	if err != nil {
		return result, fmt.Errorf("delete expired upload links: %w", err)
	}
	result.ExpiredLinks = expired
	orphaned, err := q.DeleteOrphanedVisitFiles(ctx)
	if err != nil {
		return result, fmt.Errorf("delete orphaned visit files: %w", err)
	}
	result.OrphanedFiles = orphaned
	return result, nil
}
