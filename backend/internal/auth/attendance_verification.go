package auth

import (
	"context"
	"errors"
	"time"

	authdb "github.com/Basmatireis/Makerspace-Core/backend/internal/auth/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// VerifiedIdentity is deliberately short-lived in memory and never represents
// an application session. Attendance consumes it in the same request.
type VerifiedIdentity struct {
	AccountID uuid.UUID
	PersonID  uuid.UUID
	Method    string
	Assurance authorization.Assurance
	// emailChallengeID is the emailed code that proved the identity; ConsumeVerifiedTx uses it up.
	emailChallengeID *uuid.UUID
}

func (s *Service) VerifyPasswordForAttendance(
	ctx context.Context,
	email, password, sourceKey string,
) (VerifiedIdentity, error) {
	_, normalized, normalizeErr := security.NormalizeEmail(email)
	key, allowed := s.limits.take("attendance", sourceKey, normalized, time.Now())
	if !allowed {
		return VerifiedIdentity{}, loginRateLimited(loginLimitWindow)
	}
	q := authdb.New(s.pool)
	row, err := q.GetLoginByEmail(ctx, normalized)
	hash := s.dummyHash
	if err == nil {
		hash = row.PasswordHash
	}
	valid := security.VerifyPassword(hash, password)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return VerifiedIdentity{}, err
	}
	if normalizeErr != nil || errors.Is(err, pgx.ErrNoRows) || !valid ||
		authorization.AccountStatus(row.Status) != authorization.AccountEnabled || row.ResetRequired {
		return VerifiedIdentity{}, apperror.InvalidCredentials
	}
	s.limits.succeeded(key)
	return VerifiedIdentity{
		AccountID: row.AccountID,
		PersonID:  row.PersonID,
		Method:    "password",
		Assurance: authorization.AssuranceNormal,
	}, nil
}
