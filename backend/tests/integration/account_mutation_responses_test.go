package integration_test

import (
	"encoding/json"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
)

func TestAccountMutationResponsesRespectReadAndSelfScope(t *testing.T) {
	e := newSignageEnv(t)
	operations := []struct {
		name, method, path string
		permission         authorization.Permission
	}{
		{"enable", http.MethodPost, "/enable", authorization.AccountsEnable},
		{"disable", http.MethodPost, "/disable", authorization.AccountsDisable},
		{"login-email", http.MethodPut, "/login-email", authorization.AccountsLoginEmailUpdate},
		{"password", http.MethodPut, "/password", authorization.AccountsPasswordSet},
		{"enable-email-code", http.MethodPut, "/email-code", authorization.AccountsEmailCodeManageAll},
		{"disable-email-code", http.MethodDelete, "/email-code", authorization.AccountsEmailCodeManageAll},
		{"reset-second-factors", http.MethodPost, "/second-factors/reset", authorization.AccountsMFAReset},
	}
	for _, operation := range operations {
		t.Run(operation.name, func(t *testing.T) {
			for _, access := range accountMutationAccessCases {
				t.Run(access.name, func(t *testing.T) {
					staff, target, email := accountMutationActors(t, e, operation.name, access, operation.permission)
					body := map[string]any{"expectedVersion": 1}
					switch operation.name {
					case "login-email":
						email = "updated-" + email
						body["loginEmail"] = email
					case "password":
						body["newPassword"] = "Example password for mutation test"
					case "disable-email-code":
						enableEmailCode(t, e.pool, target)
					}
					response := e.do(staff.client, staff.csrf, operation.method,
						"/accounts/"+target.accountID.String()+operation.path, body)
					assertStatus(t, response, http.StatusOK)
					result := decodeScopedAccountMutation(t, response, access.canRead())
					assertAccountMutationVersion(t, result, target.accountID, 2)
					if access.canRead() {
						assertMutationAccountDetails(t, result.Account, target.accountID, email)
					}
				})
			}
		})
	}
}

func TestAccountCreationResponseRespectsReadScope(t *testing.T) {
	e := newSignageEnv(t)
	for _, access := range accountMutationAccessCases {
		// An authenticated person already has an account.
		if access.self {
			continue
		}
		t.Run(access.name, func(t *testing.T) {
			staff := e.staff("create-"+access.name, access.permissions(authorization.AccountsCreate)...)
			personID := ids.New()
			email := access.name + "-created@example.test"
			if _, err := e.pool.Exec(testContext(t),
				"INSERT INTO people (id, first_name, last_name, email) VALUES ($1, 'Accountless', 'Person', $2)", personID, email,
			); err != nil {
				t.Fatal(err)
			}
			response := e.do(staff.client, staff.csrf, http.MethodPost, "/people/"+personID.String()+"/account",
				map[string]any{"expectedVersion": 1, "loginEmail": email})
			assertStatus(t, response, http.StatusCreated)
			location := response.Header.Get("Location")
			result := decodeScopedAccountMutation(t, response, access.canRead())
			var accountID uuid.UUID
			if err := e.pool.QueryRow(testContext(t), "SELECT id FROM accounts WHERE person_id = $1", personID).
				Scan(&accountID); err != nil {
				t.Fatal(err)
			}
			assertAccountMutationVersion(t, result, accountID, 1)
			if want := "/api/v1/accounts/" + accountID.String(); location != want {
				t.Fatalf("Location = %q, want %q", location, want)
			}
			if access.canRead() {
				assertMutationAccountDetails(t, result.Account, accountID, email)
			}
		})
	}
}

func TestAccountChallengeResponsesRespectReadAndSelfScope(t *testing.T) {
	e := newSignageEnv(t)
	operations := []struct {
		name, path, setupPath, completionPath string
		permission                            authorization.Permission
	}{
		{"reset", "/password-reset", "/reset-password", "/auth/password-reset/complete-code", authorization.AccountsPasswordReset},
		{"invitation", "/invitations", "/complete-invitation", "/auth/invitations/complete", authorization.AccountsPasswordEnrollAll},
		{"pin", "/pin-enrollment", "/complete-pin-setup", "/auth/pin/enrollment/complete", authorization.AccountsPINEnrollAll},
	}
	for _, operation := range operations {
		t.Run(operation.name, func(t *testing.T) {
			for _, access := range accountMutationAccessCases {
				t.Run(access.name, func(t *testing.T) {
					staff, target, email := accountMutationActors(t, e, operation.name, access, operation.permission)
					if operation.name == "invitation" {
						if _, err := e.pool.Exec(testContext(t),
							"DELETE FROM password_credentials WHERE auth_identity_id = $1", target.identity,
						); err != nil {
							t.Fatal(err)
						}
					}
					response := e.do(staff.client, staff.csrf, http.MethodPost,
						"/accounts/"+target.accountID.String()+operation.path, map[string]any{"expectedVersion": 1})
					assertStatus(t, response, http.StatusCreated)
					assertNoStoreAndRequestID(t, response)
					fields := []string{"expiresAt", "deliveryStatus", "setupUrl"}
					if access.canRead() {
						fields = append(fields, "account")
					}
					body := readResponse(t, response)
					assertMutationResponseFields(t, body, fields...)
					var issue openapi.PasswordResetIssue
					if err := json.Unmarshal(body, &issue); err != nil {
						t.Fatal(err)
					}
					if issue.DeliveryStatus != openapi.PasswordResetIssueDeliveryStatusManual || !issue.ExpiresAt.After(time.Now()) {
						t.Fatal("expected a manual challenge with a future expiry")
					}
					if access.canRead() {
						assertMutationAccountDetails(t, issue.Account, target.accountID, email)
					}
					setupURL, err := issue.SetupUrl.Get()
					if err != nil {
						t.Fatal("missing manual setup URL")
					}
					link, err := url.Parse(setupURL)
					if err != nil || link.IsAbs() || link.Host != "" || link.Path != operation.setupPath || link.RawQuery != "" {
						t.Fatal("invalid manual setup URL")
					}
					params, err := url.ParseQuery(link.EscapedFragment())
					if err != nil || params.Get("code") == "" {
						t.Fatal("manual setup URL omitted the code")
					}
					switch {
					case operation.name == "pin":
						if len(params) != 2 || params.Get("account") != target.accountID.String() {
							t.Fatal("manual PIN setup URL should contain the account ID and code")
						}
					case access.canRead():
						if len(params) != 2 || params.Get("email") != email {
							t.Fatal("manual setup URL should prefill the permitted login email")
						}
					default:
						if len(params) != 1 {
							t.Fatal("manual setup URL should contain only the code for a delegated caller")
						}
					}
					if !access.canRead() {
						completion := map[string]any{
							"code": params.Get("code"), "email": email, "newPassword": "Example challenge completion password",
						}
						if operation.name == "pin" {
							completion = map[string]any{
								"code": params.Get("code"), "accountId": params.Get("account"),
								"loginName": "scope-test-pin", "pin": "649281",
							}
						}
						redeem := e.do(newCookieClient(t), "", http.MethodPost, operation.completionPath, completion)
						assertStatus(t, redeem, http.StatusNoContent)
						redeem.Body.Close()
					}
				})
			}
		})
	}
}

func TestSendAccountEmailCodeResponseRespectsReadAndSelfScope(t *testing.T) {
	e := newSignageEnv(t)
	for _, access := range accountMutationAccessCases {
		t.Run(access.name, func(t *testing.T) {
			staff, target, email := accountMutationActors(t, e, "send", access, authorization.AccountsEmailCodeManageAll)
			enableEmailCode(t, e.pool, target)
			response := e.do(staff.client, staff.csrf, http.MethodPost,
				"/accounts/"+target.accountID.String()+"/email-code/send", nil)
			assertStatus(t, response, http.StatusOK)
			assertNoStoreAndRequestID(t, response)
			fields := []string{"delivery"}
			if access.canRead() {
				fields = append(fields, "address")
			}
			body := readResponse(t, response)
			assertMutationResponseFields(t, body, fields...)
			var result openapi.SendAccountEmailCodeResult
			if err := json.Unmarshal(body, &result); err != nil {
				t.Fatal(err)
			}
			if result.Delivery != openapi.SendAccountEmailCodeResultDeliveryFailed {
				t.Fatal("expected failed delivery without configured mail")
			}
			if access.canRead() && (result.Address == nil || *result.Address != email) {
				t.Fatal("expected the permitted delivery address")
			}
		})
	}
}

type accountMutationAccess struct {
	name string
	read bool
	self bool
}

var accountMutationAccessCases = []accountMutationAccess{
	{name: "mutation-only"},
	{name: "with-read", read: true},
	{name: "self", self: true},
}

func (access accountMutationAccess) permissions(mutation authorization.Permission) []authorization.Permission {
	if access.read {
		return []authorization.Permission{mutation, authorization.AccountsRead}
	}
	return []authorization.Permission{mutation}
}

func (access accountMutationAccess) canRead() bool {
	return access.read || access.self
}

func accountMutationActors(
	t *testing.T, e *signageEnv, operation string, access accountMutationAccess, permission authorization.Permission,
) (staffSession, seededAccount, string) {
	t.Helper()
	suffix := operation + "-" + access.name
	staff := e.staff(suffix, access.permissions(permission)...)
	if staff.principal.Has(authorization.AccountsRead) != access.read {
		t.Fatal("fixture assigned unexpected account read access")
	}
	if access.self {
		return staff, staff.account, "signage-" + suffix + "@example.test"
	}
	return staff, seedAccount(t, e.pool, suffix+"-target", false), suffix + "-target@example.test"
}

func decodeScopedAccountMutation(t *testing.T, response *http.Response, canRead bool) openapi.AccountMutationResult {
	t.Helper()
	fields := []string{"id", "version"}
	if canRead {
		fields = append(fields, "account")
	}
	body := readResponse(t, response)
	assertMutationResponseFields(t, body, fields...)
	var result openapi.AccountMutationResult
	if err := json.Unmarshal(body, &result); err != nil {
		t.Fatal(err)
	}
	return result
}

// Check the wire response rather than letting a typed decoder silently ignore additional fields.
func assertMutationResponseFields(t *testing.T, body []byte, expected ...string) {
	t.Helper()
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(body, &fields); err != nil {
		t.Fatal(err)
	}
	for _, field := range expected {
		if _, ok := fields[field]; !ok {
			t.Errorf("missing response field %q", field)
		}
		delete(fields, field)
	}
	for field := range fields {
		t.Errorf("unexpected response field %q", field)
	}
}

func assertAccountMutationVersion(t *testing.T, result openapi.AccountMutationResult, accountID uuid.UUID, version int64) {
	t.Helper()
	if result.Id != accountID || result.Version != version {
		t.Fatalf("account ID/version = %s/%d, want %s/%d", result.Id, result.Version, accountID, version)
	}
}

func assertMutationAccountDetails(t *testing.T, account *openapi.Account, accountID uuid.UUID, email string) {
	t.Helper()
	if account == nil || account.Id != accountID {
		t.Fatal("expected the permitted account details")
	}
	loginEmail, err := account.LoginEmail.Get()
	if err != nil || string(loginEmail) != email {
		t.Fatal("expected the permitted account login email")
	}
	if len(account.AuthIdentities) == 0 || account.PasswordStatus == "" || account.ProvisioningSource == "" {
		t.Fatal("permitted account details omitted identity, credential, or provisioning metadata")
	}
}
