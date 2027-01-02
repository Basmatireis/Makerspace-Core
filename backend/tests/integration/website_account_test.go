package integration_test

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/auth"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/website"
	"github.com/google/uuid"
)

const testWebsite = "https://website.example.test"

// websiteAccountEnv is a running API with a connected website whose server the test plays.
type websiteAccountEnv struct {
	*printPageFixture
	auth    *auth.Service
	mails   *notificationRecorder
	website *website.Service
	manager authorization.Principal
	key     string
}

func newWebsiteAccountEnv(t *testing.T) *websiteAccountEnv {
	t.Helper()
	var cfg config.Config
	g := newConnectorEnvWith(t, func(c *config.Config) {
		c.ChallengeHMACKey = []byte("website-account-test-key-32-bytes")
		cfg = *c
	})
	mails := newNotificationRecorder()
	service, err := auth.NewService(g.pool, cfg, mails)
	if err != nil {
		t.Fatal(err)
	}
	e := &websiteAccountEnv{
		printPageFixture: &printPageFixture{
			g: g, machine: g.bambu("Website printer", "bambu_h2d", "192.168.1.96", "30000006"),
			store: files.NewService(g.pool, g.fixture.store),
		},
		auth: service, mails: mails,
		website: website.NewService(g.pool, files.NewService(g.pool, g.fixture.store)).WithSessionEnder(service.EndWebsiteSessions),
	}
	e.manager, _ = signageActor(t, g.pool, "website-connector", authorization.WebsiteConnectionManage)
	e.manager.Assurance, e.manager.AuthenticatedAt = authorization.AssuranceNormal, time.Now()
	connection, err := e.website.ReadConnection(testContext(t), e.manager)
	if err != nil {
		t.Fatal(err)
	}
	address := testWebsite + "/"
	if _, err := e.website.UpdateAddress(testContext(t), e.manager, connection.Version, &address, nil); err != nil {
		t.Fatal(err)
	}
	if e.key, _, err = e.website.CreateKey(testContext(t), e.manager, nil); err != nil {
		t.Fatal(err)
	}
	return e
}

// call sends a request like the website's server does: without cookies or Origin.
func (e *websiteAccountEnv) call(method, path, key, token, body string) (int, []byte, http.Header) {
	e.g.t.Helper()
	request, err := http.NewRequestWithContext(testContext(e.g.t), method, e.g.api+path, strings.NewReader(body))
	if err != nil {
		e.g.t.Fatal(err)
	}
	if body != "" {
		request.Header.Set("Content-Type", "application/json")
	}
	if key != "" {
		request.Header.Set("X-Website-Key", key)
	}
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response, err := (&http.Client{Timeout: 10 * time.Second}).Do(request)
	if err != nil {
		e.g.t.Fatal(err)
	}
	defer response.Body.Close()
	content, err := io.ReadAll(response.Body)
	if err != nil {
		e.g.t.Fatal(err)
	}
	return response.StatusCode, content, response.Header
}

func (e *websiteAccountEnv) want(status int, method, path, key, token, body string) []byte {
	e.g.t.Helper()
	got, content, _ := e.call(method, path, key, token, body)
	if got != status {
		e.g.t.Fatalf("%s %s = %d %s, want %d", method, path, got, content, status)
	}
	return content
}

// link asks for a sign-in link and returns the token in it.
func (e *websiteAccountEnv) link(account seededAccount) string {
	e.g.t.Helper()
	token, _ := e.askForLink(account)
	return token
}

// askForLink also returns what the browser that asked keeps.
func (e *websiteAccountEnv) askForLink(account seededAccount) (token, requestToken string) {
	e.g.t.Helper()
	var email string
	if err := e.g.pool.QueryRow(
		testContext(e.g.t), `SELECT identifier_normalized FROM auth_identities WHERE id = $1`, account.identity,
	).Scan(&email); err != nil {
		e.g.t.Fatal(err)
	}
	e.mails.mu.Lock()
	delete(e.mails.codes, "login:"+strings.ToLower(email))
	e.mails.mu.Unlock()
	request, err := e.auth.RequestWebsiteLink(testContext(e.g.t), email, testWebsite, notifications.LanguageGerman, new("Firefox, Windows"), nil)
	if err != nil {
		e.g.t.Fatal(err)
	}
	for range 100 {
		e.mails.mu.Lock()
		link := e.mails.codes["login:"+strings.ToLower(email)]
		e.mails.mu.Unlock()
		if link != "" {
			token, found := strings.CutPrefix(link, testWebsite+"/account/sign-in#token=")
			if !found {
				e.g.t.Fatalf("link = %q does not lead to the registered website", link)
			}
			return token, request.Token
		}
		time.Sleep(20 * time.Millisecond)
	}
	e.g.t.Fatal("no link was mailed")
	return "", ""
}

func (e *websiteAccountEnv) signIn(account seededAccount) string {
	e.g.t.Helper()
	var session struct{ Token string }
	content := e.want(http.StatusCreated, http.MethodPost, "/website-account/sessions", e.key, "", `{"token":"`+e.link(account)+`"}`)
	if err := json.Unmarshal(content, &session); err != nil || session.Token == "" {
		e.g.t.Fatalf("session = %s, %v", content, err)
	}
	return session.Token
}

func TestWebsiteSignInLinkWorksOnceAndOnlyForTheWebsitesServer(t *testing.T) {
	e := newWebsiteAccountEnv(t)
	visitor := e.g.staff("web-visitor-" + uuid.NewString()[:8])
	token := e.link(visitor.account)
	body := `{"token":"` + token + `"}`
	e.want(http.StatusUnauthorized, http.MethodPost, "/website-account/sessions", "", "", body)
	e.want(http.StatusUnauthorized, http.MethodPost, "/website-account/sessions", "wrong", "", body)
	e.want(http.StatusUnauthorized, http.MethodPost, "/website-account/sign-in-links", "", "", `{"email":"a@example.test"}`)
	e.want(http.StatusAccepted, http.MethodPost, "/website-account/sign-in-links", e.key, "", `{"email":"nobody@example.test"}`)
	e.want(http.StatusUnauthorized, http.MethodPost, "/website-account/sessions", e.key, "", `{"token":"`+token+`x"}`)
	e.want(http.StatusCreated, http.MethodPost, "/website-account/sessions", e.key, "", body)
	e.want(http.StatusUnauthorized, http.MethodPost, "/website-account/sessions", e.key, "", body)

	// A newer link replaces an older one, an expired one is worthless.
	old := e.link(visitor.account)
	latest := e.link(visitor.account)
	e.want(http.StatusUnauthorized, http.MethodPost, "/website-account/sessions", e.key, "", `{"token":"`+old+`"}`)
	e.exec(`UPDATE auth_challenges SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'
		WHERE kind = 'website_link'`)
	e.want(http.StatusUnauthorized, http.MethodPost, "/website-account/sessions", e.key, "", `{"token":"`+latest+`"}`)
}

func TestApprovedLinkSignsInTheBrowserThatAsked(t *testing.T) {
	e := newWebsiteAccountEnv(t)
	visitor := e.g.staff("web-approve-" + uuid.NewString()[:8])
	const sessions, links = "/website-account/sessions", "/website-account/sign-in-links"
	asked := func(requestToken string) string { return `{"requestToken":"` + requestToken + `"}` }
	opened := func(token string) string { return `{"token":"` + token + `"}` }
	token, browser := e.askForLink(visitor.account)

	// Looking at the link, as a mail scanner would, signs nobody in.
	var link struct {
		Device      *string
		SameBrowser bool
	}
	for own, body := range map[bool]string{
		false: opened(token), true: `{"token":"` + token + `","requestToken":"` + browser + `"}`,
	} {
		content := e.want(http.StatusOK, http.MethodPost, links+"/lookup", e.key, "", body)
		if err := json.Unmarshal(content, &link); err != nil {
			t.Fatal(err)
		}
		if link.Device == nil || *link.Device != "Firefox, Windows" || link.SameBrowser != own {
			t.Fatalf("link = %s", content)
		}
	}
	e.want(http.StatusUnauthorized, http.MethodPost, sessions, e.key, "", asked(browser))

	e.want(http.StatusUnauthorized, http.MethodPost, links+"/lookup", "", "", opened(token))
	e.want(http.StatusUnauthorized, http.MethodPost, links+"/approve", "", "", opened(token))
	e.want(http.StatusUnauthorized, http.MethodPost, links+"/approve", e.key, "", opened(token+"x"))
	e.want(http.StatusUnauthorized, http.MethodPost, links+"/approve", e.key, "", opened(browser))
	e.want(http.StatusUnauthorized, http.MethodPost, sessions, e.key, "", asked(browser))
	for range 2 {
		e.want(http.StatusNoContent, http.MethodPost, links+"/approve", e.key, "", opened(token))
	}
	e.want(http.StatusUnprocessableEntity, http.MethodPost, sessions, e.key, "", `{}`)
	e.want(http.StatusUnprocessableEntity, http.MethodPost, sessions, e.key, "", `{"token":"`+token+`","requestToken":"`+browser+`"}`)
	e.want(http.StatusUnauthorized, http.MethodPost, sessions, "", "", asked(browser))
	var session struct{ Token string }
	content := e.want(http.StatusCreated, http.MethodPost, sessions, e.key, "", asked(browser))
	if err := json.Unmarshal(content, &session); err != nil {
		t.Fatal(err)
	}
	e.want(http.StatusOK, http.MethodGet, "/website-account/profile", e.key, session.Token, "")
	e.want(http.StatusUnauthorized, http.MethodPost, sessions, e.key, "", asked(browser))
	e.want(http.StatusUnauthorized, http.MethodPost, sessions, e.key, "", opened(token))

	// A newer request ends the older one, also one that was approved; approving the newer never signs in the older.
	first, firstBrowser := e.askForLink(visitor.account)
	e.want(http.StatusNoContent, http.MethodPost, links+"/approve", e.key, "", opened(first))
	second, secondBrowser := e.askForLink(visitor.account)
	e.want(http.StatusUnauthorized, http.MethodPost, sessions, e.key, "", asked(firstBrowser))
	e.want(http.StatusUnauthorized, http.MethodPost, sessions, e.key, "", asked(secondBrowser))
	e.want(http.StatusNoContent, http.MethodPost, links+"/approve", e.key, "", opened(second))
	e.want(http.StatusUnauthorized, http.MethodPost, sessions, e.key, "", asked(firstBrowser))
	// An approval ends with the link.
	e.exec(`UPDATE auth_challenges SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'
		WHERE kind = 'website_link'`)
	e.want(http.StatusUnauthorized, http.MethodPost, sessions, e.key, "", asked(secondBrowser))

	// An address without an account gets the same answer, and its request never works.
	content = e.want(http.StatusAccepted, http.MethodPost, links, e.key, "", `{"email":"nobody@example.test","device":"Safari, iPhone"}`)
	var unknown struct{ RequestToken string }
	if err := json.Unmarshal(content, &unknown); err != nil || unknown.RequestToken == "" {
		t.Fatalf("request = %s, %v", content, err)
	}
	e.want(http.StatusUnauthorized, http.MethodPost, sessions, e.key, "", asked(unknown.RequestToken))
}

func TestOnlyTheWebsitesServerTellsItsPlaces(t *testing.T) {
	e := newWebsiteAccountEnv(t)
	body := `{"devices":[{"slug":"drehbank","name":{"de":"Drehbank","en":"Lathe"}}],"materialGroups":[]}`
	e.want(http.StatusUnauthorized, http.MethodPut, "/website/places", "", "", body)
	e.want(http.StatusUnauthorized, http.MethodPut, "/website/places", "wrong", "", body)
	events := func() (count int) {
		t.Helper()
		if err := e.g.pool.QueryRow(testContext(t), `SELECT count(*) FROM audit_events WHERE action = 'website_places.updated'`).Scan(&count); err != nil {
			t.Fatal(err)
		}
		return count
	}
	// Telling the same again is no change.
	for range 2 {
		e.want(http.StatusNoContent, http.MethodPut, "/website/places", e.key, "", body)
	}
	if got := events(); got != 1 {
		t.Fatalf("audit events = %d", got)
	}
	reader, _ := signageActor(t, e.g.pool, "website-places-reader", authorization.WebsiteRead)
	devices, _, err := e.website.ReadMachines(testContext(t), reader)
	if err != nil || len(devices) != 1 || devices[0].Slug != "drehbank" || devices[0].Name.En == nil {
		t.Fatalf("devices = %+v, %v", devices, err)
	}
	// The key opens nothing else in the website area.
	e.want(http.StatusUnauthorized, http.MethodGet, "/website/machines", e.key, "", "")
}

func TestWebsiteSessionReachesOnlyTheVisitorsOwnThings(t *testing.T) {
	e := newWebsiteAccountEnv(t)
	suffix := uuid.NewString()[:8]
	// Even somebody who may see every job in the app gets only their own on the website.
	visitor := e.g.staff("web-own-"+suffix, authorization.MachineJobsRead, authorization.OrdersRead, authorization.PeopleReadAll)
	other := e.g.staff("web-other-" + suffix)
	own, foreign := visitor.account.personID, other.account.personID
	job, foreignJob := e.job(&own, nil, &foreign, "Lamp shade"), e.job(&foreign, nil, &own, "Secret")
	run, foreignRun := e.run(&job), e.run(&foreignJob)
	_, _, video, preview := e.files(run)
	session := e.signIn(visitor.account)

	var list struct {
		Total int
		Items []struct{ ID, Title, Status string }
	}
	if err := json.Unmarshal(e.want(http.StatusOK, http.MethodGet, "/website-account/jobs", e.key, session, ""), &list); err != nil {
		t.Fatal(err)
	}
	if list.Total != 1 || len(list.Items) != 1 || list.Items[0].Title != "Lamp shade" || list.Items[0].Status != "successful" {
		t.Fatalf("jobs = %+v", list)
	}
	var detail struct {
		Prints []struct {
			RunID         string `json:"runId"`
			ViewerIsStaff bool
			Timelapse     *struct{ SizeBytes int }
		}
	}
	content := e.want(http.StatusOK, http.MethodGet, "/website-account/jobs/"+job.String(), e.key, session, "")
	if err := json.Unmarshal(content, &detail); err != nil {
		t.Fatal(err)
	}
	if len(detail.Prints) != 1 || detail.Prints[0].Timelapse == nil || detail.Prints[0].ViewerIsStaff {
		t.Fatalf("job = %s", content)
	}
	for _, path := range printPagePaths(run, preview) {
		e.want(http.StatusOK, http.MethodGet, path, e.key, session, "")
	}
	if got := e.want(http.StatusOK, http.MethodGet, "/print-pages/"+run.String()+"/timelapse/content", e.key, session, ""); len(got) != len(video) {
		t.Fatalf("timelapse has %d bytes, want %d", len(got), len(video))
	}
	e.want(http.StatusNotFound, http.MethodGet, "/website-account/jobs/"+foreignJob.String(), e.key, session, "")
	_, _, _, foreignPreview := e.files(foreignRun)
	for _, path := range printPagePaths(foreignRun, foreignPreview) {
		e.want(http.StatusNotFound, http.MethodGet, path, e.key, session, "")
	}
	// Neither the key alone nor a session of the app opens the account.
	apiURL, err := url.Parse(e.g.api)
	if err != nil {
		t.Fatal(err)
	}
	appSession := ""
	for _, cookie := range visitor.client.Jar.Cookies(apiURL) {
		if cookie.Name == "makerspace_session" {
			appSession = cookie.Value
		}
	}
	if response, _ := e.g.rawGet(visitor.client, "/auth/me"); appSession == "" || response.StatusCode != http.StatusOK {
		t.Fatalf("app session = %q, %d", appSession, response.StatusCode)
	}
	if response, _ := e.g.rawGet(visitor.client, "/website-account/profile"); response.StatusCode != http.StatusUnauthorized {
		t.Fatalf("the app's cookie opened the account: %d", response.StatusCode)
	}
	e.want(http.StatusUnauthorized, http.MethodGet, "/website-account/profile", e.key, "", "")
	e.want(http.StatusUnauthorized, http.MethodGet, "/website-account/profile", e.key, appSession, "")
	e.want(http.StatusOK, http.MethodGet, "/website-account/profile", e.key, session, "")
	e.want(http.StatusOK, http.MethodGet, "/me/notifications/settings", e.key, session, "")

	// Without the key the session is worth nothing, and the rest of the app does not know it.
	e.want(http.StatusUnauthorized, http.MethodGet, "/website-account/profile", "", session, "")
	e.want(http.StatusUnauthorized, http.MethodGet, "/print-pages/"+run.String(), "", session, "")
	e.want(http.StatusUnauthorized, http.MethodGet, "/machine-jobs", e.key, session, "")
	request, err := http.NewRequestWithContext(testContext(t), http.MethodGet, e.g.api+"/auth/me", nil)
	if err != nil {
		t.Fatal(err)
	}
	request.AddCookie(&http.Cookie{Name: "makerspace_session", Value: session})
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()
	if response.StatusCode != http.StatusUnauthorized {
		t.Fatalf("the website's session opened the app: %d", response.StatusCode)
	}
	if _, err := e.auth.Authenticate(testContext(t), session); !apperror.IsCode(err, "unauthenticated") {
		t.Fatalf("the app accepted the website's session: %v", err)
	}

	e.want(http.StatusNoContent, http.MethodPost, "/auth/logout", e.key, session, "")
	e.want(http.StatusUnauthorized, http.MethodGet, "/website-account/profile", e.key, session, "")
}

func TestWebsiteAccountCosts(t *testing.T) {
	e := newWebsiteAccountEnv(t)
	visitor := e.g.staff("web-costs-" + uuid.NewString()[:8])
	person := visitor.account.personID
	job := e.job(&person, nil, nil, "Lamp shade")
	// What somebody else owes never shows.
	other := e.g.staff("web-debtor-" + uuid.NewString()[:8]).account.personID
	e.exec(`UPDATE machine_jobs SET operator_person_id = $2 WHERE id = $1`, e.job(&other, nil, &person, "Secret"), person)
	e.exec(`INSERT INTO orders (id, reference, customer_kind, customer_person_id)
		VALUES ($1, 'O-2031-900002', 'person', $2)`, ids.New(), other)
	order, item := ids.New(), ids.New()
	e.exec(`INSERT INTO orders (id, reference, customer_kind, customer_person_id)
		VALUES ($1, 'O-2031-900001', 'person', $2)`, order, person)
	e.exec(`INSERT INTO order_items (id, order_id, position, kind, description, quantity, unit, unit_price, amount)
		VALUES ($1, $2, 1, 'manual', 'Sticker', 1, 'piece', 4.50, 4.50)`, item, order)
	e.exec(`UPDATE orders SET status = 'finalized', total_amount = 4.50, finalized_at = now() WHERE id = $1`, order)
	session := e.signIn(visitor.account)
	var costs struct {
		OpenAmount string
		OpenOrders []struct {
			State string
			Items []struct{ Description string }
		}
	}
	content := e.want(http.StatusOK, http.MethodGet, "/website-account/costs", e.key, session, "")
	if err := json.Unmarshal(content, &costs); err != nil {
		t.Fatal(err)
	}
	if costs.OpenAmount != "4.50" || len(costs.OpenOrders) != 1 || costs.OpenOrders[0].State != "open" ||
		len(costs.OpenOrders[0].Items) != 1 {
		t.Fatalf("costs = %s", content)
	}
	e.want(http.StatusOK, http.MethodGet, "/website-account/jobs/"+job.String(), e.key, session, "")
}

func TestChangingTheWebsiteEndsItsSessions(t *testing.T) {
	e := newWebsiteAccountEnv(t)
	ctx := testContext(t)
	visitor := e.g.staff("web-ends-" + uuid.NewString()[:8])
	session := e.signIn(visitor.account)
	reader, _ := signageActor(t, e.g.pool, "website-no-connection", authorization.WebsiteManage, authorization.WebsitePublish)
	_, _, err := e.website.CreateKey(ctx, reader, nil)
	wantWebsiteError(t, err, apperror.PermissionDenied)
	_, err = e.website.UpdateAddress(ctx, reader, 1, nil, nil)
	wantWebsiteError(t, err, apperror.PermissionDenied)
	_, err = e.website.ReadConnection(ctx, reader)
	wantWebsiteError(t, err, apperror.PermissionDenied)
	wantWebsiteError(t, e.website.DeleteKey(ctx, reader, nil), apperror.PermissionDenied)

	key, connection, err := e.website.CreateKey(ctx, e.manager, nil)
	if err != nil {
		t.Fatal(err)
	}
	e.want(http.StatusUnauthorized, http.MethodGet, "/website-account/profile", e.key, session, "")
	e.want(http.StatusUnauthorized, http.MethodGet, "/website-account/profile", key, session, "")
	e.key = key
	session = e.signIn(visitor.account)
	if _, err = e.website.UpdateAddress(ctx, e.manager, connection.Version, nil, nil); err != nil {
		t.Fatal(err)
	}
	e.want(http.StatusUnauthorized, http.MethodGet, "/website-account/profile", key, session, "")
	if _, err = e.auth.AuthenticateWebsite(ctx, session); !apperror.IsCode(err, "unauthenticated") {
		t.Fatalf("session after disconnecting: %v", err)
	}
	_, err = e.website.UpdateAddress(ctx, e.manager, connection.Version, nil, nil)
	wantWebsiteError(t, err, apperror.StaleWrite)
	// Ordinary sessions stay.
	if response, _ := e.g.rawGet(visitor.client, "/auth/me"); response.StatusCode != http.StatusOK {
		t.Fatalf("app session ended too: %d", response.StatusCode)
	}
}

func TestWebsiteSessionEndsWithTheAccountAndSurvivesPolicies(t *testing.T) {
	e := newWebsiteAccountEnv(t)
	visitor := e.g.staff("web-account-" + uuid.NewString()[:8]).account
	session := e.signIn(visitor)
	// The session follows none of the app's policies, so changing them does not touch it.
	var policy *uuid.UUID
	if err := e.g.pool.QueryRow(testContext(t), `SELECT session_policy_id FROM sessions WHERE restriction = 'website'
		AND account_id = $1`, visitor.accountID).Scan(&policy); err != nil || policy != nil {
		t.Fatalf("policy = %v, %v", policy, err)
	}
	token := e.link(visitor)
	e.exec(`UPDATE accounts SET status = 'disabled' WHERE id = $1`, visitor.accountID)
	e.want(http.StatusUnauthorized, http.MethodGet, "/website-account/profile", e.key, session, "")
	e.want(http.StatusUnauthorized, http.MethodPost, "/website-account/sessions", e.key, "", `{"token":"`+token+`"}`)
}

func TestWebsiteLinkGivesOneSessionToSimultaneousRequests(t *testing.T) {
	e := newWebsiteAccountEnv(t)
	token := e.link(e.g.staff("web-race-" + uuid.NewString()[:8]).account)
	results := make(chan error, 4)
	for range cap(results) {
		go func() {
			_, err := e.auth.LoginWithWebsiteLink(testContext(t), token, nil)
			results <- err
		}()
	}
	signedIn := 0
	for range cap(results) {
		if err := <-results; err == nil {
			signedIn++
		} else if !apperror.IsCode(err, "invalid_credentials") {
			t.Error(err)
		}
	}
	if signedIn != 1 {
		t.Fatalf("%d sessions from one link", signedIn)
	}
}

func TestRepeatedAddressDoesNotUseUpTheWebsitesLinks(t *testing.T) {
	e := newWebsiteAccountEnv(t)
	for range 20 {
		if _, err := e.auth.RequestWebsiteLink(testContext(t), "flood@example.test", testWebsite, notifications.LanguageEnglish, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	var used int
	if err := e.g.pool.QueryRow(testContext(t), `SELECT COALESCE(sum(attempt_count), 0) FROM auth_rate_limits
		WHERE action = 'website_link_request'`).Scan(&used); err != nil {
		t.Fatal(err)
	}
	if used != 5 {
		t.Fatalf("%d requests counted against all visitors, want 5", used)
	}
}

func TestWebsiteConnectionNeedsARecentSignIn(t *testing.T) {
	e := newWebsiteAccountEnv(t)
	ctx := testContext(t)
	session := e.signIn(e.g.staff("web-fresh-" + uuid.NewString()[:8]).account)
	stale := e.manager
	stale.AuthenticatedAt = time.Now().Add(-time.Hour)
	connection, err := e.website.ReadConnection(ctx, stale)
	if err != nil {
		t.Fatal(err)
	}
	other := "https://other.example.test"
	_, addressErr := e.website.UpdateAddress(ctx, stale, connection.Version, &other, nil)
	_, _, createErr := e.website.CreateKey(ctx, stale, nil)
	for _, err := range []error{addressErr, createErr, e.website.DeleteKey(ctx, stale, nil)} {
		if !apperror.IsCode(err, "reauthentication_required") {
			t.Fatalf("stale sign-in: %v", err)
		}
	}
	e.want(http.StatusOK, http.MethodGet, "/website-account/profile", e.key, session, "")
	// Another address signs everybody out, and a withdrawn key closes the account.
	if _, err := e.website.UpdateAddress(ctx, e.manager, connection.Version, &other, nil); err != nil {
		t.Fatal(err)
	}
	e.want(http.StatusUnauthorized, http.MethodGet, "/website-account/profile", e.key, session, "")
	if err := e.website.DeleteKey(ctx, e.manager, nil); err != nil {
		t.Fatal(err)
	}
	e.want(http.StatusUnauthorized, http.MethodPost, "/website-account/sign-in-links", e.key, "", `{"email":"a@example.test"}`)
}

func TestConsentFromTheWebsiteNamesItsPlace(t *testing.T) {
	e := newWebsiteAccountEnv(t)
	visitor := e.g.staff("web-consent-" + uuid.NewString()[:8]).account
	session := e.signIn(visitor)
	var category uuid.UUID
	if err := e.g.pool.QueryRow(testContext(t), `SELECT id FROM notification_categories
		WHERE key = 'news'`).Scan(&category); err != nil {
		t.Fatal(err)
	}
	body := `{"place":"app","answers":[{"categoryId":"` + category.String() + `","granted":true}]}`
	e.want(http.StatusOK, http.MethodPut, "/me/notifications/consents", e.key, session, body)
	var place string
	if err := e.g.pool.QueryRow(testContext(t), `SELECT place FROM notification_consents WHERE person_id = $1`,
		visitor.personID).Scan(&place); err != nil || place != "website" {
		t.Fatalf("place = %q, %v", place, err)
	}
}
