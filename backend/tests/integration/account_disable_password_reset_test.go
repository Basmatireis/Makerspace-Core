package integration_test

import (
	"errors"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/accounts"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/security"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestAccountDisableInvalidatesExistingPasswordResets(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	cfg := integrationConfig(t)
	notifier := newNotificationRecorder()
	accountService := accounts.NewService(pool, cfg, notifier)
	authService, err := auth.NewService(pool, cfg, notifier)
	if err != nil {
		t.Fatal(err)
	}
	staff := seedAccount(t, pool, "disable-reset-staff", true)
	principal := authorization.Principal{AccountID: staff.accountID, Master: true}
	target := seedAccount(t, pool, "disable-reset-target", false)
	const email = "disable-reset-target@example.test"
	const source = "203.0.113.66"
	if err := authService.RequestPasswordReset(ctx, email, source, nil); err != nil {
		t.Fatal(err)
	}
	oldCode := notifier.code(email)
	if oldCode == "" {
		t.Fatal("expected a reset code before disablement")
	}

	const legacyToken = "legacy-reset-fixture"
	if _, err := pool.Exec(ctx, `
		INSERT INTO password_reset_tokens (id, account_id, token_digest, expires_at)
		VALUES ($1, $2, $3, now() + interval '30 minutes')`,
		ids.New(), target.accountID, security.DigestToken(legacyToken)); err != nil {
		t.Fatal(err)
	}
	sessionID := ids.New()
	if _, err := pool.Exec(ctx, `
		INSERT INTO sessions (
			id, account_id, auth_identity_id, token_digest, csrf_digest, auth_method, idle_expires_at, absolute_expires_at
		)
		VALUES ($1, $2, $3, $4, $5, 'password', now() + interval '1 hour', now() + interval '2 hours')`,
		sessionID, target.accountID, target.identity,
		security.DigestToken("session-fixture"), security.DigestToken("csrf-fixture")); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO auth_challenges (id, account_id, auth_identity_id, kind, code_digest, delivery_address, expires_at)
		VALUES ($1, $2, $3, 'email_verification', $4, $5, now() + interval '30 minutes')`,
		ids.New(), target.accountID, target.identity,
		security.ChallengeDigest(cfg.ChallengeHMACKey, string(auth.ChallengeEmailVerification), target.accountID, oldCode),
		email); err != nil {
		t.Fatal(err)
	}

	// An audit write failure must roll back the status, session and reset changes together.
	if _, err := pool.Exec(ctx, `ALTER TABLE audit_events
		ADD CONSTRAINT reject_disable_audit CHECK (action <> 'account.disabled')`); err != nil {
		t.Fatal(err)
	}
	requestID := ids.New()
	_, err = accountService.SetStatus(ctx, principal, target.accountID, authorization.AccountDisabled, 1, &requestID)
	var constraintErr *pgconn.PgError
	if !errors.As(err, &constraintErr) || constraintErr.ConstraintName != "reject_disable_audit" {
		t.Fatalf("expected the disable audit write to fail: %v", err)
	}
	assertCount(t, pool, `SELECT count(*) FROM accounts WHERE id=$1 AND status='enabled' AND version=1`, 1, target.accountID)
	assertCount(t, pool, `SELECT count(*) FROM sessions WHERE id=$1 AND revoked_at IS NULL`, 1, sessionID)
	assertCount(t, pool, `SELECT count(*) FROM auth_challenges
		WHERE account_id=$1 AND kind='password_reset' AND used_at IS NULL AND cancelled_at IS NULL`, 1, target.accountID)
	assertCount(t, pool, `SELECT count(*) FROM password_reset_tokens WHERE account_id=$1`, 1, target.accountID)
	assertCount(t, pool, `SELECT count(*) FROM audit_events WHERE request_id=$1`, 0, requestID)

	if _, err := pool.Exec(ctx, `ALTER TABLE audit_events DROP CONSTRAINT reject_disable_audit`); err != nil {
		t.Fatal(err)
	}
	if _, err := accountService.SetStatus(ctx, principal, target.accountID, authorization.AccountDisabled, 1, &requestID); err != nil {
		t.Fatalf("disable account: %v", err)
	}
	assertCount(t, pool, `SELECT count(*) FROM accounts WHERE id=$1 AND status='disabled'`, 1, target.accountID)
	assertCount(t, pool, `SELECT count(*) FROM sessions
		WHERE id=$1 AND revoked_at IS NOT NULL AND revocation_reason='account_disabled'`, 1, sessionID)
	assertCount(t, pool, `SELECT count(*) FROM audit_events
		WHERE request_id=$1 AND action='account.disabled' AND resource_id=$2 AND actor_account_id=$3`,
		1, requestID, target.accountID, staff.accountID)
	assertCount(t, pool, `SELECT count(*) FROM auth_challenges
		WHERE account_id=$1 AND kind='email_verification' AND used_at IS NULL AND cancelled_at IS NULL`, 1, target.accountID)

	expectAppCode(t, authService.CompletePasswordResetCode(ctx, email, oldCode, resetPassword, source, nil), "challenge_invalid")
	expectAppCode(t, authService.RedeemPasswordReset(ctx, legacyToken, resetPassword, nil), "password_reset_invalid")
}

func TestAccountDisablePreservesSubsequentAdministrativePasswordReset(t *testing.T) {
	for _, status := range []authorization.AccountStatus{authorization.AccountDisabled, authorization.AccountEnabled} {
		t.Run(string(status), func(t *testing.T) {
			pool := migratedPool(t)
			ctx := testContext(t)
			cfg := integrationConfig(t)
			notifier := newNotificationRecorder()
			accountService := accounts.NewService(pool, cfg, notifier)
			authService, err := auth.NewService(pool, cfg, notifier)
			if err != nil {
				t.Fatal(err)
			}
			staff := seedAccount(t, pool, "provision-disabled-staff", true)
			principal := authorization.Principal{AccountID: staff.accountID, Master: true}
			target := seedAccount(t, pool, "provision-disabled-target", false)
			disabled, err := accountService.SetStatus(ctx, principal, target.accountID, authorization.AccountDisabled, 1, nil)
			if err != nil {
				t.Fatalf("disable account: %v", err)
			}
			issued, err := accountService.IssuePasswordReset(ctx, principal, target.accountID, disabled.Version, nil)
			if err != nil {
				t.Fatalf("issue administrative reset after disablement: %v", err)
			}
			const email = "provision-disabled-target@example.test"
			code := notifier.code(email)
			if code == "" {
				t.Fatal("expected an administrative reset code after disablement")
			}
			if _, err := accountService.SetStatus(ctx, principal, target.accountID, status, issued.Account.Version, nil); err != nil {
				t.Fatalf("set account status to %s: %v", status, err)
			}
			if err := authService.CompletePasswordResetCode(ctx, email, code, resetPassword, "203.0.113.66", nil); err != nil {
				t.Fatalf("complete administrative reset after setting status to %s: %v", status, err)
			}
			assertCount(t, pool, `SELECT count(*) FROM accounts WHERE id=$1 AND status=$2`, 1, target.accountID, string(status))
		})
	}
}

func TestAccountDisableBlocksConcurrentPublicPasswordResetRequest(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	notifier := newNotificationRecorder()
	service, err := auth.NewService(pool, integrationConfig(t), notifier)
	if err != nil {
		t.Fatal(err)
	}
	target := seedAccount(t, pool, "disable-public-reset-race", false)
	gate, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = gate.Rollback(ctx) }()
	var gatePID int32
	if err := gate.QueryRow(ctx, `SELECT pg_backend_pid()`).Scan(&gatePID); err != nil {
		t.Fatal(err)
	}
	if _, err := gate.Exec(ctx, `UPDATE accounts SET status='disabled' WHERE id=$1`, target.accountID); err != nil {
		t.Fatal(err)
	}

	const email = "disable-public-reset-race@example.test"
	requestID := ids.New()
	done := make(chan error, 1)
	go func() {
		done <- service.RequestPasswordReset(ctx, email, "203.0.113.66", &requestID)
	}()
	// Keep the update uncommitted until the public request has seen the old status and waits for the account lock.
	deadline := time.Now().Add(5 * time.Second)
	for {
		var waiting bool
		if err := pool.QueryRow(ctx, `SELECT EXISTS (
			SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
			AND wait_event_type='Lock' AND $1 = ANY(pg_blocking_pids(pid))
		)`, gatePID).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		if waiting {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("public reset did not wait for the account lock")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if err := gate.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatalf("public reset must return the same response for disabled accounts: %v", err)
	}
	if notifier.code(email) != "" {
		t.Fatal("a reset code was sent after concurrent disablement")
	}
	assertCount(t, pool, `SELECT count(*) FROM auth_challenges WHERE account_id=$1 AND kind='password_reset'`, 0, target.accountID)
	assertCount(t, pool, `SELECT count(*) FROM audit_events WHERE request_id=$1`, 0, requestID)
}
