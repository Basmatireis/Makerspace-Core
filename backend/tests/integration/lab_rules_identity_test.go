package integration_test

import (
	"bytes"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/accounts"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/admin"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/laborordnung"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestLabRulesStatusIsReadOnlyAndSelfConfirmationIsIdempotent(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	accountID, err := admin.NewService(pool).BootstrapMaster(ctx, admin.BootstrapInput{
		FirstName: "Warning", LastName: "Member", LoginEmail: "warning-login@example.test", Password: bootstrapPassword,
	})
	if err != nil {
		t.Fatal(err)
	}
	var personID uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT person_id FROM accounts WHERE id=$1`, accountID).Scan(&personID); err != nil {
		t.Fatal(err)
	}
	warningRoleID := ids.New()
	if _, err := pool.Exec(
		ctx,
		`INSERT INTO roles (id,name,laborordnung_mode) VALUES ($1,'Lab warning','warning')`,
		warningRoleID,
	); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(
		ctx,
		`INSERT INTO person_roles (person_id,role_id) VALUES ($1,$2)`,
		personID,
		warningRoleID,
	); err != nil {
		t.Fatal(err)
	}
	versionID := insertPublishedLabRulesVersion(t, pool, accountID, "2026.1")

	authService, err := auth.NewService(pool, integrationConfig(t), nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := authService.Login(
		ctx,
		"warning-login@example.test",
		bootstrapPassword,
		"lab-rules-login",
		nil,
	); err != nil {
		t.Fatal(err)
	}
	assertCount(t, pool, `SELECT count(*) FROM laborordnung_confirmations WHERE person_id=$1`, 0, personID)

	service := laborordnung.NewService(pool, notifyrules.NewSystemEvents(nil), nil)
	status, err := service.Evaluate(ctx, personID)
	if err != nil {
		t.Fatal(err)
	}
	if status.Mode != "warning" || status.State != "outdated" || !status.ActionRequired ||
		status.CurrentVersion == nil ||
		status.CurrentVersion.ID != versionID ||
		status.LatestConfirmedAt != nil {
		t.Fatalf("unexpected warning status: %#v", status)
	}
	if _, err := service.Evaluate(ctx, personID); err != nil {
		t.Fatal(err)
	}
	assertCount(t, pool, `SELECT count(*) FROM laborordnung_confirmations WHERE person_id=$1`, 0, personID)

	principal := authorization.Principal{
		AccountID:       accountID,
		PersonID:        personID,
		Master:          true,
		Assurance:       authorization.AssuranceNormal,
		AuthenticatedAt: time.Now().UTC(),
	}
	other := seedAccount(t, pool, "other-member", false)
	if _, err := pool.Exec(ctx, `INSERT INTO person_roles (person_id,role_id) VALUES ($1,$2)`, other.personID, warningRoleID); err != nil {
		t.Fatal(err)
	}
	outdated := ids.New()
	if _, err := service.ConfirmOwn(ctx, principal, outdated, nil); !apperror.IsCode(err, "lab_rules_version_outdated") {
		t.Fatalf("confirming another version error=%v, want lab_rules_version_outdated", err)
	}
	status, err = service.ConfirmOwn(ctx, principal, versionID, nil)
	if err != nil || status.State != "current" || status.ActionRequired || status.LatestConfirmedVersion == nil ||
		status.LatestConfirmedVersion.ID != versionID || status.LatestConfirmedAt == nil {
		t.Fatalf("status after confirmation: %#v err=%v", status, err)
	}
	again, err := service.ConfirmOwn(ctx, principal, versionID, nil)
	if err != nil || again.State != "current" || !again.LatestConfirmedAt.Equal(*status.LatestConfirmedAt) {
		t.Fatalf("repeated confirmation: %#v err=%v", again, err)
	}
	assertCount(t, pool, `
		SELECT count(*) FROM laborordnung_confirmations
		WHERE person_id=$1 AND version_id=$2 AND method='app' AND confirmed_by_account_id IS NULL`, 1, personID, versionID)
	assertCount(t, pool, `SELECT count(*) FROM audit_events WHERE action='laborordnung.confirmation.created'`, 1)
	// Confirming records only the signed-in person.
	assertCount(t, pool, `SELECT count(*) FROM laborordnung_confirmations WHERE person_id=$1`, 0, other.personID)
	otherStatus, err := service.Evaluate(ctx, other.personID)
	if err != nil || otherStatus.State != "outdated" {
		t.Fatalf("other person's status: %#v err=%v", otherStatus, err)
	}

	blockingRoleID := ids.New()
	if _, err := pool.Exec(
		ctx,
		`INSERT INTO roles (id,name,laborordnung_mode) VALUES ($1,'Admission block','blocking')`,
		blockingRoleID,
	); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(
		ctx,
		`INSERT INTO person_roles (person_id,role_id) VALUES ($1,$2)`,
		personID,
		blockingRoleID,
	); err != nil {
		t.Fatal(err)
	}
	status, err = service.Evaluate(ctx, personID)
	if err != nil || status.Mode != "blocking" {
		t.Fatalf("strongest effective policy = %#v err=%v", status, err)
	}
}

func TestLabRulesSelfConfirmationRefusesWhenNotRequiredOrUnavailable(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	service := laborordnung.NewService(pool, notifyrules.NewSystemEvents(nil), nil)
	person := seedAccount(t, pool, "unrequired-member", false)
	principal := authorization.Principal{AccountID: person.accountID, PersonID: person.personID}
	if _, err := service.ConfirmOwn(ctx, principal, ids.New(), nil); !apperror.IsCode(err, "lab_rules_not_required") {
		t.Fatalf("confirmation without a Lab Rules role error=%v, want lab_rules_not_required", err)
	}
	roleID := ids.New()
	if _, err := pool.Exec(ctx, `INSERT INTO roles (id,name,laborordnung_mode) VALUES ($1,'Lab members','blocking')`, roleID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO person_roles (person_id,role_id) VALUES ($1,$2)`, person.personID, roleID); err != nil {
		t.Fatal(err)
	}
	if _, err := service.ConfirmOwn(ctx, principal, ids.New(), nil); !apperror.IsCode(err, "lab_rules_unavailable") {
		t.Fatalf("confirmation without an effective version error=%v, want lab_rules_unavailable", err)
	}
	future := insertPublishedLabRulesVersionAt(t, pool, person.accountID, "2027.1", time.Now().Add(24*time.Hour))
	if _, err := service.ConfirmOwn(ctx, principal, future, nil); !apperror.IsCode(err, "lab_rules_unavailable") {
		t.Fatalf("confirming a version that is not yet effective error=%v, want lab_rules_unavailable", err)
	}
	assertCount(t, pool, `SELECT count(*) FROM laborordnung_confirmations`, 0)
}

func TestAuthenticationIdentityUsabilityProjection(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	cfg := integrationConfig(t)
	accountID, err := admin.NewService(pool).BootstrapMaster(ctx, admin.BootstrapInput{
		FirstName: "Usability", LastName: "Projection", LoginEmail: "usability-login@example.test", Password: bootstrapPassword,
	})
	if err != nil {
		t.Fatal(err)
	}
	var personID uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT person_id FROM accounts WHERE id=$1`, accountID).Scan(&personID); err != nil {
		t.Fatal(err)
	}
	principal := authorization.Principal{AccountID: accountID, PersonID: personID, Master: true}
	service := accounts.NewService(pool, cfg, nil)
	identityUsable := func(kind accounts.IdentityKind) bool {
		t.Helper()
		account, getErr := service.Get(ctx, principal, accountID)
		if getErr != nil {
			t.Fatal(getErr)
		}
		for _, identity := range account.AuthIdentities {
			if identity.Kind == kind {
				return identity.Usable
			}
		}
		t.Fatalf("%s identity missing from projection", kind)
		return false
	}
	if _, err := pool.Exec(
		ctx,
		`UPDATE auth_identities SET verified_at=NULL WHERE account_id=$1 AND kind='password'`,
		accountID,
	); err != nil {
		t.Fatal(err)
	}
	if !identityUsable(accounts.IdentityPassword) {
		t.Fatal("unverified password identity with a usable credential was projected unusable")
	}
	if _, err := pool.Exec(
		ctx,
		`UPDATE password_credentials SET reset_required=true WHERE auth_identity_id=(SELECT id FROM auth_identities WHERE account_id=$1 AND kind='password')`,
		accountID,
	); err != nil {
		t.Fatal(err)
	}
	if identityUsable(accounts.IdentityPassword) {
		t.Fatal("reset-required password identity was projected usable")
	}

	providerID, oidcIdentityID := ids.New(), ids.New()
	if _, err := pool.Exec(
		ctx,
		`INSERT INTO oidc_providers (id,slug,display_name,issuer,client_id,encrypted_client_secret,enabled) VALUES ($1,'usability','Usability SSO','https://usability.example.test','client',$2,false)`,
		providerID,
		[]byte{1},
	); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(
		ctx,
		`INSERT INTO auth_identities (id,account_id,kind,provider_id,issuer,subject,verified_at) VALUES ($1,$2,'oidc',$3,'https://usability.example.test','subject',now())`,
		oidcIdentityID,
		accountID,
		providerID,
	); err != nil {
		t.Fatal(err)
	}
	if identityUsable(accounts.IdentityOIDC) {
		t.Fatal("OIDC identity for a disabled provider was projected usable")
	}
	if _, err := pool.Exec(ctx, `UPDATE oidc_providers SET enabled=true WHERE id=$1`, providerID); err != nil {
		t.Fatal(err)
	}
	if !identityUsable(accounts.IdentityOIDC) {
		t.Fatal("OIDC identity for an enabled provider was projected unusable")
	}
	if _, err := pool.Exec(
		ctx,
		`UPDATE auth_identities SET disabled_at=now() WHERE id=$1`,
		oidcIdentityID,
	); err != nil {
		t.Fatal(err)
	}
	if identityUsable(accounts.IdentityOIDC) {
		t.Fatal("disabled OIDC identity was projected usable")
	}
}

func TestStandaloneEmailVerificationIsSingleUse(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	cfg := integrationConfig(t)
	notifier := newNotificationRecorder()
	loginEmail := "verify-login@example.test"
	accountID, err := admin.NewService(pool).BootstrapMaster(ctx, admin.BootstrapInput{
		FirstName: "Verify", LastName: "Member", LoginEmail: loginEmail, Password: bootstrapPassword,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(
		ctx,
		`UPDATE auth_identities SET verified_at=NULL WHERE account_id=$1 AND kind='password'`,
		accountID,
	); err != nil {
		t.Fatal(err)
	}
	service, err := auth.NewService(pool, cfg, notifier)
	if err != nil {
		t.Fatal(err)
	}
	principal := authorization.Principal{AccountID: accountID}
	if err := service.RequestOwnEmailVerification(ctx, principal, nil); err != nil {
		t.Fatal(err)
	}
	code := notifier.verificationCode(loginEmail)
	if code == "" {
		t.Fatal("verification code was not delivered")
	}
	var storedDigest []byte
	if err := pool.QueryRow(
		ctx,
		`SELECT code_digest FROM auth_challenges WHERE account_id=$1 AND kind='email_verification'`,
		accountID,
	).Scan(&storedDigest); err != nil {
		t.Fatal(err)
	}
	if string(storedDigest) == code {
		t.Fatal("verification code was stored in plaintext")
	}
	if err := service.CompleteEmailVerification(
		ctx,
		strings.ToUpper(loginEmail),
		strings.ToLower(code),
		"verification-source",
		nil,
	); err != nil {
		t.Fatal(err)
	}
	var verified bool
	if err := pool.QueryRow(
		ctx,
		`SELECT verified_at IS NOT NULL FROM auth_identities WHERE account_id=$1 AND kind='password'`,
		accountID,
	).Scan(&verified); err != nil {
		t.Fatal(err)
	}
	if !verified {
		t.Fatal("password identity was not verified")
	}
	if err := service.CompleteEmailVerification(ctx, loginEmail, code, "verification-replay", nil); !apperror.IsCode(
		err,
		"challenge_invalid",
	) {
		t.Fatalf("replayed verification returned %v", err)
	}
}

func insertPublishedLabRulesVersion(t *testing.T, pool *pgxpool.Pool, accountID uuid.UUID, revision string) uuid.UUID {
	t.Helper()
	return insertPublishedLabRulesVersionAt(t, pool, accountID, revision, time.Now().Add(-time.Minute))
}

// insertPublishedLabRulesVersionAt publishes a version that takes effect at effectiveAt.
func insertPublishedLabRulesVersionAt(
	t *testing.T,
	pool *pgxpool.Pool,
	accountID uuid.UUID,
	revision string,
	effectiveAt time.Time,
) uuid.UUID {
	t.Helper()
	ctx := testContext(t)
	fileID, versionID := ids.New(), ids.New()
	digest := bytes.Repeat([]byte{5}, 32)
	if _, err := pool.Exec(ctx, `
		INSERT INTO files (id,storage_key,original_filename,content_type,size_bytes,sha256,created_by_account_id)
		VALUES ($1,$2,'lab-rules.pdf','application/pdf',4,$3,$4)`, fileID, "lab-rules/"+fileID.String(), digest, accountID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO laborordnung_versions (id,status,human_revision,pdf_file_id,pdf_sha256,effective_at,published_at,created_by_account_id)
		VALUES ($1,'published',$2,$3,$4,$6,now(),$5)`, versionID, revision, fileID, digest, accountID, effectiveAt.UTC()); err != nil {
		t.Fatal(err)
	}
	return versionID
}
