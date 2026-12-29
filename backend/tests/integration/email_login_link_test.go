package integration_test

import (
	"net/http"
	"net/url"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
)

const emailLinkSource = "203.0.113.80"

// askForEmailLink asks for a sign-in mail and returns what the asking browser keeps and the code of the mailed link.
func askForEmailLink(
	t *testing.T, service *auth.Service, notifier *notificationRecorder, email string,
) (auth.SignInRequest, string) {
	t.Helper()
	notifier.forgetLoginCode(email)
	device := "Firefox, Windows"
	request, err := service.RequestEmailCode(testContext(t), email, emailLinkSource, &device, nil)
	if err != nil {
		t.Fatal(err)
	}
	return request, notifier.loginCode(t, email)
}

func TestEmailLoginLinkSignsInTheAskingBrowser(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	service, notifier := newEmailCodeAuth(t, pool)
	account := seedAccount(t, pool, "link-login", false)
	enableEmailCode(t, pool, account)
	email := "link-login@example.test"
	finish := func(token string) error {
		_, err := loginSession(service.FinishEmailLogin(ctx, token, "", nil))
		return err
	}
	expectRefused := func(what string, err error) {
		t.Helper()
		if !apperror.IsCode(err, "invalid_credentials") {
			t.Fatalf("%s: error=%v, want invalid_credentials", what, err)
		}
	}

	replaced, _ := askForEmailLink(t, service, notifier, email)
	asked, code := askForEmailLink(t, service, notifier, email)
	// Only the digest of what the browser keeps is stored.
	assertCount(t, pool, `SELECT count(*) FROM auth_challenges WHERE request_digest=convert_to($1,'UTF8')`, 0, asked.Token)

	// Opening the link, as mail scanners do too, neither signs anybody in nor uses it up.
	for range 2 {
		link, err := service.ReadEmailLoginLink(ctx, email, code, emailLinkSource, nil, nil)
		if err != nil || !link.Waiting || link.SameBrowser || link.Device == nil || *link.Device != "Firefox, Windows" {
			t.Fatalf("link on another device=%#v err=%v", link, err)
		}
	}
	link, err := service.ReadEmailLoginLink(ctx, email, code, emailLinkSource, &asked.Token, nil)
	if err != nil || !link.SameBrowser {
		t.Fatalf("link in the asking browser=%#v err=%v", link, err)
	}
	expectRefused("finish before the confirmation", finish(asked.Token))

	// A wrong code counts like a typed one and confirms nothing.
	wrong := "000000"
	if code == wrong {
		wrong = "000001"
	}
	expectRefused("confirm with a wrong code", service.ApproveEmailLogin(ctx, email, wrong, emailLinkSource, nil))
	assertCount(t, pool, `SELECT count(*) FROM email_code_failures WHERE account_id=$1`, 1, account.accountID)
	expectRefused("finish after a wrong code", finish(asked.Token))

	for range 2 { // pressing twice is no error
		if err := service.ApproveEmailLogin(ctx, email, code, emailLinkSource, nil); err != nil {
			t.Fatal(err)
		}
	}
	expectRefused("finish of a replaced request", finish(replaced.Token))
	session, err := loginSession(service.FinishEmailLogin(ctx, asked.Token, "", nil))
	if err != nil {
		t.Fatal(err)
	}
	if authenticated, err := service.Authenticate(ctx, session.Token); err != nil || authenticated.AuthMethod != "email_code" ||
		authenticated.Principal.AccountID != account.accountID {
		t.Fatalf("session=%#v err=%v", authenticated, err)
	}
	expectRefused("finish twice", finish(asked.Token))
	_, err = service.LoginWithEmailCode(ctx, email, code, emailLinkSource, nil)
	expectRefused("code after the sign-in", err)
	for _, action := range []string{"auth.email_code_login_approved", "auth.email_code_login_succeeded"} {
		assertCount(t, pool, `SELECT count(*) FROM audit_events WHERE action=$1 AND resource_id=$2`, 1, action, account.accountID)
	}

	// Expired, or the account disabled after the confirmation: no session.
	for _, change := range []string{
		`UPDATE auth_challenges SET created_at=now()-interval '20 minutes', expires_at=now()-interval '1 minute' WHERE account_id=$1`,
		`UPDATE accounts SET status='disabled' WHERE id=$1`,
	} {
		asked, code = askForEmailLink(t, service, notifier, email)
		if err := service.ApproveEmailLogin(ctx, email, code, emailLinkSource, nil); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, change, account.accountID); err != nil {
			t.Fatal(err)
		}
		expectRefused(change, finish(asked.Token))
	}
}

func TestEmailLoginLinkKeepsSecondFactorAndWebSignInRules(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	cfg := integrationConfig(t)
	cfg.EncryptionKeys = [][]byte{make([]byte, 32)}
	cfg.Environment = "test"
	notifier := newNotificationRecorder()
	service, err := auth.NewService(pool, cfg, notifier)
	if err != nil {
		t.Fatal(err)
	}
	withTOTP := seedAccount(t, pool, "link-totp", false)
	enableEmailCode(t, pool, withTOTP)
	if err := service.EnrollFixtureTOTP(ctx, withTOTP.accountID, []byte("12345678901234567890")); err != nil {
		t.Fatal(err)
	}
	email := "link-totp@example.test"
	asked, code := askForEmailLink(t, service, notifier, email)
	if err := service.ApproveEmailLogin(ctx, email, code, emailLinkSource, nil); err != nil {
		t.Fatal(err)
	}
	result, err := service.FinishEmailLogin(ctx, asked.Token, "", nil)
	if err != nil || result.Pending == nil || result.Session != nil {
		t.Fatalf("finish with a second factor=%#v err=%v", result, err)
	}
	if _, err := service.FinishEmailLogin(ctx, asked.Token, "website", nil); apperror.IsCode(err, "invalid_credentials") || err == nil {
		t.Fatalf("finish with an unknown purpose error=%v", err)
	}

	// Without web.sign_in only the notification settings open; the refusal leaves the link usable.
	visitor := seedAccount(t, pool, "link-visitor", false)
	enableEmailCode(t, pool, visitor)
	revokeWebSignIn(t, pool)
	email = "link-visitor@example.test"
	asked, code = askForEmailLink(t, service, notifier, email)
	if err := service.ApproveEmailLogin(ctx, email, code, emailLinkSource, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := service.FinishEmailLogin(ctx, asked.Token, "", nil); !apperror.IsCode(err, "web_sign_in_not_permitted") {
		t.Fatalf("visitor sign-in error=%v", err)
	}
	session, err := loginSession(service.FinishEmailLogin(ctx, asked.Token, auth.RestrictionNotificationSettings, nil))
	if err != nil {
		t.Fatal(err)
	}
	assertCount(t, pool, `SELECT count(*) FROM sessions WHERE account_id=$1 AND restriction='notification_settings'`, 1,
		visitor.accountID)
	if session.Token == "" {
		t.Fatal("no session token")
	}
}

func TestEmailLoginLinkOverHTTP(t *testing.T) {
	pool := migratedPool(t)
	h := newMFAHarness(t, pool)
	account := seedAccount(t, pool, "link-http", false)
	enableEmailCode(t, pool, account)
	email := "link-http@example.test"
	const cookieName = "makerspace_email_login"

	// Every address gets the same answer: an HttpOnly cookie, and then "waiting".
	stranger := newCookieClient(t)
	response := h.do(stranger, http.MethodPost, "/auth/email-code", map[string]any{"email": "nobody@example.test"})
	assertStatus(t, response, http.StatusAccepted)
	cookies := response.Cookies()
	if len(cookies) != 1 || cookies[0].Name != cookieName || !cookies[0].HttpOnly || cookies[0].SameSite == http.SameSiteNoneMode ||
		cookies[0].MaxAge <= 0 || cookies[0].MaxAge > 600 {
		t.Fatalf("cookies of the request=%v", cookies)
	}
	waiting := func(client *http.Client) bool {
		t.Helper()
		response := h.do(client, http.MethodPost, "/auth/email-code/finish", map[string]any{})
		assertStatus(t, response, http.StatusOK)
		var answer openapi.EmailLoginWaiting
		decodeResponse(t, response, &answer)
		return answer.Waiting
	}
	if !waiting(stranger) {
		t.Fatal("an unknown address answers differently from a link that waits")
	}

	// The same link opened on a phone signs in the computer, not the phone.
	notifier := newNotificationRecorder()
	service, err := auth.NewService(pool, h.cfg, notifier)
	if err != nil {
		t.Fatal(err)
	}
	asked, code := askForEmailLink(t, service, notifier, email)
	computer, phone := newCookieClient(t), newCookieClient(t)
	serverURL, _ := url.Parse(h.server.URL)
	computer.Jar.SetCookies(serverURL, []*http.Cookie{{Name: cookieName, Value: asked.Token, Path: "/"}})
	proof := map[string]any{"email": email, "code": code}
	for client, same := range map[*http.Client]bool{computer: true, phone: false} {
		response := h.do(client, http.MethodPost, "/auth/email-code/lookup", proof)
		assertStatus(t, response, http.StatusOK)
		var link openapi.EmailLoginLink
		decodeResponse(t, response, &link)
		if link.SameBrowser != same || !link.Waiting {
			t.Fatalf("link=%#v, want sameBrowser %v", link, same)
		}
	}
	if !waiting(computer) || waiting(phone) {
		t.Fatal("only the browser that asked may wait")
	}
	assertStatus(t, h.do(phone, http.MethodPost, "/auth/email-code/approve", proof), http.StatusNoContent)
	if waiting(phone) || hasCookie(phone, h.server.URL, h.cfg.SessionCookieName) {
		t.Fatal("the confirming device was signed in")
	}
	assertStatus(t, h.do(computer, http.MethodPost, "/auth/email-code/finish", map[string]any{}), http.StatusNoContent)
	h.me(computer)
}

func TestEmailLoginLinkSentByAdministratorHasNobodyToConfirm(t *testing.T) {
	pool := migratedPool(t)
	ctx := testContext(t)
	service, notifier := newEmailCodeAuth(t, pool)
	account := seedAccount(t, pool, "link-admin", false)
	enableEmailCode(t, pool, account)
	email := "link-admin@example.test"
	asked, _ := askForEmailLink(t, service, notifier, email)
	notifier.forgetLoginCode(email)
	staff := seedAccount(t, pool, "link-admin-master", true)
	master := authorization.Principal{AccountID: staff.accountID, Master: true}
	if _, err := service.SendEmailCodeAsAdmin(ctx, master, account.accountID, nil); err != nil {
		t.Fatal(err)
	}
	code := notifier.loginCode(t, email)
	link, err := service.ReadEmailLoginLink(ctx, email, code, emailLinkSource, &asked.Token, nil)
	if err != nil || link.Waiting || link.SameBrowser || link.Device != nil {
		t.Fatalf("link of an administrator=%#v err=%v", link, err)
	}
	if err := service.ApproveEmailLogin(ctx, email, code, emailLinkSource, nil); !apperror.IsCode(err, "invalid_credentials") {
		t.Fatalf("confirm without a waiting browser error=%v", err)
	}
	if _, err := loginSession(service.LoginWithEmailCode(ctx, email, code, emailLinkSource, nil)); err != nil {
		t.Fatalf("sign in on the device itself: %v", err)
	}
}
