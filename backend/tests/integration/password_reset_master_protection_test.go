package integration_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/accounts"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	mailservice "github.com/Basmatireis/Makerspace-Core/backend/internal/mail"
)

func TestPasswordResetIssuanceProtectsMasterAccounts(t *testing.T) {
	for _, delivery := range []struct {
		name   string
		status auth.DeliveryStatus
		err    error
	}{
		{name: "mail", status: auth.DeliverySent},
		{name: "manual", status: auth.DeliveryManual, err: mailservice.ErrDisabled},
	} {
		t.Run(delivery.name, func(t *testing.T) {
			pool := migratedPool(t)
			ctx := testContext(t)
			notifier := &countingNotifier{notificationRecorder: newNotificationRecorder(), fail: delivery.err}
			service := accounts.NewService(pool, integrationConfig(t), notifier)

			masterTarget := seedAccount(t, pool, "reset-master-target", true)
			memberTarget := seedAccount(t, pool, "reset-member-target", false)
			masterActor := seedAccount(t, pool, "reset-master-actor", true)
			master, err := authorization.LoadPermissionsFrom(ctx, pool, authorization.Principal{
				AccountID:       masterActor.accountID,
				PersonID:        masterActor.personID,
				Assurance:       authorization.AssuranceStrongMFA,
				AuthenticatedAt: time.Now().UTC(),
			})
			if err != nil {
				t.Fatal(err)
			}
			delegate, _ := principalWithPermissions(t, pool, "reset-delegate", string(authorization.AccountsPasswordReset))
			if !master.Master || delegate.Master || !delegate.Has(authorization.AccountsPasswordReset) {
				t.Fatal("expected a master and a non-master with password reset permission")
			}

			issue, err := service.IssuePasswordReset(ctx, delegate, masterTarget.accountID, 1, nil)
			requireAppError(t, err, http.StatusForbidden, "permission_denied")
			if issue.SetupURL != nil || issue.DeliveryStatus != "" || !issue.ExpiresAt.IsZero() {
				t.Fatal("forbidden reset returned delivery data")
			}
			if notifier.resets.Load() != 0 {
				t.Fatal("forbidden reset called the mail notifier")
			}
			assertCount(t, pool, `SELECT count(*) FROM auth_challenges WHERE account_id=$1 AND kind='password_reset'`,
				0, masterTarget.accountID)
			assertCount(t, pool, `SELECT count(*) FROM audit_events WHERE resource_id=$1 AND action='account.password_reset_issued'`,
				0, masterTarget.accountID)
			assertCount(t, pool, `SELECT count(*) FROM accounts WHERE id=$1 AND version=1`, 1, masterTarget.accountID)

			for _, allowed := range []struct {
				name   string
				actor  authorization.Principal
				target seededAccount
			}{
				{name: "master to master", actor: master, target: masterTarget},
				{name: "delegate to non-master", actor: delegate, target: memberTarget},
			} {
				t.Run(allowed.name, func(t *testing.T) {
					issue, err := service.IssuePasswordReset(testContext(t), allowed.actor, allowed.target.accountID, 1, nil)
					if err != nil {
						t.Fatal(err)
					}
					if issue.DeliveryStatus != delivery.status || (issue.SetupURL != nil) != (delivery.status == auth.DeliveryManual) {
						t.Fatalf("delivery status = %q, has manual link = %t", issue.DeliveryStatus, issue.SetupURL != nil)
					}
					assertCount(t, pool, `SELECT count(*) FROM auth_challenges
						WHERE account_id=$1 AND kind='password_reset' AND delivery_status=$2`,
						1, allowed.target.accountID, string(delivery.status))
					assertCount(t, pool, `SELECT count(*) FROM audit_events
						WHERE resource_id=$1 AND action='account.password_reset_issued' AND actor_account_id=$2`,
						1, allowed.target.accountID, allowed.actor.AccountID)
				})
			}
			if got := notifier.resets.Load(); got != 2 {
				t.Fatalf("mail notifier called %d times, want 2", got)
			}
		})
	}
}
