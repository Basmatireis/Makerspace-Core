package integration_test

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
)

func expectCode(t *testing.T, err error, code, what string) {
	t.Helper()
	if !apperror.IsCode(err, code) {
		t.Fatalf("%s error = %v, want %s", what, err, code)
	}
}

// publishFixture confirms the fixture's event and puts it on the public page with public signup switched on.
func (e *staffingEnv) publishFixture(fixture *eventFixture) {
	e.t.Helper()
	ctx := testContext(e.t)
	e.transition(fixture, events.EventStatusConfirmed)
	title := fixture.event.Name
	owner := e.master.PersonID
	updated, err := e.events.Update(ctx, e.master, fixture.event.ID, events.EventInput{
		Name: fixture.event.Name, OwnerPersonID: &owner, PublicTitle: &title, PublicSignupEnabled: true,
		ExpectedVersion: fixture.event.Version,
	}, nil)
	if err != nil {
		e.t.Fatal(err)
	}
	if fixture.event, err = e.events.SetPublished(ctx, e.master, fixture.event.ID, updated.Version, true, nil); err != nil {
		e.t.Fatal(err)
	}
}

// Members register for an event when they hold one of its roles and every required training; capacity and
// duplicates are enforced, only organizers see who registered, and only staffing sees e-mail addresses.
func TestEventAttendanceRulesAndMemberRegistration(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	fixture := e.newEventFixture("Soldering workshop", e.now.Add(48*time.Hour).Truncate(time.Minute), 1)
	e.transition(&fixture, events.EventStatusConfirmed)

	trainingID := ids.New()
	e.exec(`INSERT INTO trainings(id,name) VALUES($1,'Soldering basics')`, trainingID)
	participants := e.role("Workshop participants", nil, authorization.EventsRead, authorization.EventsSignup)
	readers := e.role("Event readers", nil, authorization.EventsRead, authorization.EventsSignup)
	names := e.role("Attendee names", nil, authorization.EventsRead, authorization.EventsReadAssignments)
	staffing := e.person("attendance-staffing", e.role("Attendance staffing", nil, authorization.EventsRead,
		authorization.EventsStaffingManage).ID)
	nameReader := e.person("attendance-names", names.ID)

	capacity := 2
	input := events.AttendanceInput{
		Capacity: &capacity, EligibilityMode: events.EligibilityRoles, RoleIDs: []uuid.UUID{participants.ID},
		TrainingIDs: []uuid.UUID{trainingID},
	}
	// Only events.manage sets up a registration.
	if _, err := e.events.CreateAttendance(ctx, staffing, fixture.event.ID, input, nil); !errors.Is(
		err, apperror.PermissionDenied) {
		t.Fatalf("staffing create error = %v", err)
	}
	attendance, err := e.events.CreateAttendance(ctx, e.master, fixture.event.ID, input, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = e.events.CreateAttendance(ctx, e.master, fixture.event.ID, input, nil); !apperror.IsCode(
		err, "attendance_exists") {
		t.Fatalf("second registration for the event error = %v", err)
	}
	// Signup without an account needs eligibility anyone and no trainings.
	invalid := input
	invalid.ShiftID = &fixture.shift.ID
	invalid.PublicSignup = events.PublicSignupVerified
	if _, err = e.events.CreateAttendance(ctx, e.master, fixture.event.ID, invalid, nil); err == nil {
		t.Fatal("public signup with roles was accepted")
	}

	outsider := e.person("attendance-outsider", readers.ID)
	_, err = e.events.Register(ctx, outsider, fixture.event.ID, attendance.ID, nil)
	expectCode(t, err, "person_not_eligible", "register without role")

	first := e.person("attendance-first", participants.ID)
	_, err = e.events.Register(ctx, first, fixture.event.ID, attendance.ID, nil)
	expectCode(t, err, "training_missing", "register without training")
	list, err := e.events.ListAttendance(ctx, first, fixture.event.ID)
	if err != nil || len(list) != 1 || list[0].MissingRoles || len(list[0].MissingTrainings) != 1 ||
		list[0].AttendeesIncluded {
		t.Fatalf("member view before training = %#v, err=%v", list, err)
	}

	e.exec(`INSERT INTO training_records(person_id,training_id,status) VALUES($1,$2,'trained')`, first.PersonID, trainingID)
	own, err := e.events.Register(ctx, first, fixture.event.ID, attendance.ID, nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = e.events.Register(ctx, first, fixture.event.ID, attendance.ID, nil)
	expectCode(t, err, "already_registered", "register twice")

	second := e.person("attendance-second", participants.ID)
	e.exec(`INSERT INTO training_records(person_id,training_id,status) VALUES($1,$2,'trained')`, second.PersonID, trainingID)
	if _, err = e.events.Register(ctx, second, fixture.event.ID, attendance.ID, nil); err != nil {
		t.Fatal(err)
	}
	third := e.person("attendance-third", participants.ID)
	e.exec(`INSERT INTO training_records(person_id,training_id,status) VALUES($1,$2,'trained')`, third.PersonID, trainingID)
	_, err = e.events.Register(ctx, third, fixture.event.ID, attendance.ID, nil)
	expectCode(t, err, "registration_full", "register when full")

	// What each viewer sees.
	list, err = e.events.ListAttendance(ctx, first, fixture.event.ID)
	if err != nil || list[0].OwnAttendeeID == nil || *list[0].OwnAttendeeID != own.ID || list[0].AttendeeCount != 2 ||
		len(list[0].Attendees) != 0 {
		t.Fatalf("member view = %#v, err=%v", list, err)
	}
	list, err = e.events.ListAttendance(ctx, nameReader, fixture.event.ID)
	if err != nil || !list[0].AttendeesIncluded || len(list[0].Attendees) != 2 || list[0].Attendees[0].FirstName == nil ||
		list[0].Attendees[0].Email != nil {
		t.Fatalf("name reader view = %#v, err=%v", list, err)
	}
	list, err = e.events.ListAttendance(ctx, staffing, fixture.event.ID)
	if err != nil || len(list[0].Attendees) != 2 || list[0].Attendees[0].Email == nil {
		t.Fatalf("staffing view = %#v, err=%v", list, err)
	}

	// Members cancel only their own registration; others' answer not found.
	expectNotFound(t, e.events.CancelAttendee(ctx, second, fixture.event.ID, own.ID, nil), "cancel someone else's")
	if err = e.events.DeleteAttendance(ctx, e.master, fixture.event.ID, attendance.ID, attendance.Version, nil); !apperror.IsCode(
		err, "attendance_has_attendees") {
		t.Fatalf("delete with attendees error = %v", err)
	}
	if err = e.events.CancelAttendee(ctx, first, fixture.event.ID, own.ID, nil); err != nil {
		t.Fatal(err)
	}
	// Organizers add someone by name and e-mail address and remove anyone; rules do not apply, capacity does.
	added, err := e.events.AddAttendee(ctx, staffing, fixture.event.ID, attendance.ID, events.AttendeeInput{
		FirstName: "Grace", LastName: "Guest", Email: stringPointer("grace.guest@example.test"),
	}, nil)
	if err != nil || added.Source != events.AttendeeSourceStaffEntry {
		t.Fatalf("staff entry = %#v, err=%v", added, err)
	}
	if _, err = e.events.AddAttendee(ctx, first, fixture.event.ID, attendance.ID, events.AttendeeInput{
		FirstName: "No", LastName: "Right", Email: stringPointer("no.right@example.test"),
	}, nil); !errors.Is(err, apperror.PermissionDenied) {
		t.Fatalf("member adds attendee error = %v", err)
	}
	if err = e.events.CancelAttendee(ctx, staffing, fixture.event.ID, added.ID, nil); err != nil {
		t.Fatal(err)
	}
	assertCount(t, e.pool, `SELECT count(*) FROM audit_events WHERE action LIKE 'event_attendee.%' AND metadata->>'eventId'=$1`,
		5, fixture.event.ID.String())
}

// People without an account register on the public page anonymously or with a code-confirmed e-mail address, see
// only listed registrations, and cancel with their management link.
func TestEventAttendancePublicRegistration(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	fixture := e.newEventFixture("Open lab night", e.now.Add(48*time.Hour).Truncate(time.Minute), 1)
	e.publishFixture(&fixture)

	anonymous, err := e.events.CreateAttendance(ctx, e.master, fixture.event.ID, events.AttendanceInput{
		PublicSignup: events.PublicSignupAnonymous,
	}, nil)
	if err != nil || !anonymous.IsPublic {
		t.Fatalf("anonymous registration = %#v, err=%v", anonymous, err)
	}
	verified, err := e.events.CreateAttendance(ctx, e.master, fixture.event.ID, events.AttendanceInput{
		ShiftID: &fixture.shift.ID, PublicSignup: events.PublicSignupVerified,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	public, err := e.events.GetPublic(ctx, fixture.event.PublicID)
	if err != nil || len(public.Attendance) != 2 || !public.Attendance[0].Open {
		t.Fatalf("public attendance = %#v, err=%v", public.Attendance, err)
	}

	result, err := e.events.RegisterPublic(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.10"}, anonymous.ID,
		events.PublicRegistrationInput{Anonymous: true}, nil)
	if err != nil || !result.Attendee.IsAnonymous || result.ManagementURL != nil {
		t.Fatalf("anonymous registration = %#v, err=%v", result, err)
	}
	// An anonymous registration is refused where only confirmed addresses are taken.
	_, err = e.events.RegisterPublic(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.11"}, verified.ID,
		events.PublicRegistrationInput{Anonymous: true}, nil)
	expectCode(t, err, "signup_unavailable", "anonymous on verified")

	email := "lab.visitor@example.test"
	_, err = e.events.RegisterPublic(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.12"}, verified.ID,
		events.PublicRegistrationInput{FirstName: "Lab", LastName: "Visitor", Email: &email,
			EmailCode: stringPointer("000000")}, nil)
	expectCode(t, err, "email_code_invalid", "wrong code")
	code := emailCode(t, e.events, fixture.event.PublicID, &email)
	registered, err := e.events.RegisterPublic(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.12"}, verified.ID,
		events.PublicRegistrationInput{FirstName: "Lab", LastName: "Visitor", Email: &email, EmailCode: code}, nil)
	if err != nil || registered.ManagementURL == nil || registered.Attendee.Source != events.AttendeeSourcePublic {
		t.Fatalf("verified registration = %#v, err=%v", registered, err)
	}
	// A code works once.
	_, err = e.events.RegisterPublic(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.13"}, verified.ID,
		events.PublicRegistrationInput{FirstName: "Lab", LastName: "Visitor", Email: &email, EmailCode: code}, nil)
	expectCode(t, err, "email_code_invalid", "reused code")
	assertCount(t, e.pool, `SELECT count(*) FROM event_attendees WHERE management_token_digest IS NOT NULL`, 1)

	token := strings.SplitN(*registered.ManagementURL, "#token=", 2)[1]
	if err = e.events.CancelPublicRegistration(ctx, token, nil); err != nil {
		t.Fatal(err)
	}
	expectNotFound(t, e.events.CancelPublicRegistration(ctx, token, nil), "cancel twice")
	// A cancelled registration without an account keeps no personal data.
	assertCount(t, e.pool, `SELECT count(*) FROM event_attendees WHERE id = '`+registered.Attendee.ID.String()+
		`' AND personal_data_erased_at IS NOT NULL AND first_name_snapshot IS NULL AND email_normalized IS NULL`, 1)

	// An unlisted registration is neither shown nor open.
	sessions, err := e.events.ListSessions(ctx, e.master, fixture.event.ID)
	if err != nil || len(sessions) != 1 {
		t.Fatalf("sessions = %#v, err=%v", sessions, err)
	}
	members, err := e.events.CreateAttendance(ctx, e.master, fixture.event.ID, events.AttendanceInput{
		SessionID: &sessions[0].ID,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = e.events.RegisterPublic(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.14"}, members.ID,
		events.PublicRegistrationInput{Anonymous: true}, nil)
	expectCode(t, err, "signup_unavailable", "unlisted registration")
	public, err = e.events.GetPublic(ctx, fixture.event.PublicID)
	if err != nil || len(public.Attendance) != 2 {
		t.Fatalf("public attendance after unlisted = %#v, err=%v", public.Attendance, err)
	}
}

// Positions carry their own public listing and signup mode, and may require trainings of members.
func TestEventPositionSignupRules(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	start := e.now.Add(48 * time.Hour).Truncate(time.Minute)
	fixture := e.newEventFixture("Maker fair", start, 1)
	e.publishFixture(&fixture)
	trainingID := ids.New()
	e.exec(`INSERT INTO trainings(id,name) VALUES($1,'Laser cutter')`, trainingID)

	shift, err := e.events.CreateShift(ctx, e.master, fixture.event.ID, events.ShiftInput{
		Name: "Booth", StartsAt: start, EndsAt: start.Add(2 * time.Hour), Status: "open",
		Requirements: []events.RequirementInput{
			{Name: "Greeter", RequiredCount: 2, PublicSignup: events.PublicSignupAnonymous},
			{Name: "Laser demo", RequiredCount: 1, TrainingIDs: []uuid.UUID{trainingID}},
		},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !shift.IsPublic || !shift.Requirements[0].IsPublic || shift.Requirements[1].IsPublic ||
		len(shift.Requirements[1].TrainingIDs) != 1 {
		t.Fatalf("shift = %#v", shift)
	}
	greeter, laser := shift.Requirements[0].ID, shift.Requirements[1].ID
	// A public shift whose positions say explicitly that they are not public keeps them so.
	hidden, err := e.events.CreateShift(ctx, e.master, fixture.event.ID, events.ShiftInput{
		Name: "Backstage", StartsAt: start, EndsAt: start.Add(time.Hour), Status: "open", IsPublic: true,
		Requirements: []events.RequirementInput{{Name: "Stage crew", RequiredCount: 1, PublicSignup: events.PublicSignupNone}},
	}, nil)
	if err != nil || hidden.Requirements[0].IsPublic || hidden.Requirements[0].PublicSignup != events.PublicSignupNone {
		t.Fatalf("hidden shift = %#v, err=%v", hidden, err)
	}
	public, err := e.events.GetPublic(ctx, fixture.event.PublicID)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range public.Shifts {
		if item.ID == shift.ID && (len(item.Requirements) != 1 || item.Requirements[0].ID != greeter) {
			t.Fatalf("public positions = %#v", item.Requirements)
		}
	}
	anonymous, err := e.events.SignupAnonymous(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.30"}, events.AssignmentInput{
		ShiftID: shift.ID, RequirementID: greeter, Anonymous: true,
	}, nil)
	if err != nil || !anonymous.Assignment.IsAnonymous || anonymous.ManagementURL != nil {
		t.Fatalf("anonymous helper = %#v, err=%v", anonymous, err)
	}
	_, err = e.events.SignupAnonymous(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.31"}, events.AssignmentInput{
		ShiftID: shift.ID, RequirementID: laser, Anonymous: true,
	}, nil)
	expectCode(t, err, "signup_unavailable", "anonymous on members-only position")

	member := e.person("position-member", e.role("Position members", nil, authorization.EventsRead,
		authorization.EventsSignup).ID)
	_, err = e.events.Join(ctx, member, fixture.event.ID, shift.ID, laser, nil)
	expectCode(t, err, "training_missing", "join without training")
	participation, err := e.events.Participation(ctx, member, fixture.event.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range participation.Shifts {
		for _, position := range item.Positions {
			if position.ID == laser && (position.Joinable || position.Reason != events.JoinReasonTraining ||
				len(position.MissingTrainings) != 1) {
				t.Fatalf("laser position = %#v", position)
			}
		}
	}
	e.exec(`INSERT INTO training_records(person_id,training_id,status) VALUES($1,$2,'trained')`, member.PersonID, trainingID)
	if _, err = e.events.Join(ctx, member, fixture.event.ID, shift.ID, laser, nil); err != nil {
		t.Fatal(err)
	}
	// Anonymous helpers count without names, also for people who see names.
	helpers, err := e.events.Helpers(ctx, e.master, fixture.event.ID)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, helper := range helpers.Helpers {
		if helper.IsAnonymous {
			found = helper.DisplayName == nil && helper.Email == nil
		}
	}
	if !found {
		t.Fatalf("helpers = %#v", helpers.Helpers)
	}
}

// Public registration only works for registrations whose programme item or shift is on the public page, a code
// confirms one signup only, and a closed event refuses cancelling by link and mails no codes.
func TestEventAttendancePublicRegistrationLimits(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	fixture := e.newEventFixture("Repair cafe", e.now.Add(48*time.Hour).Truncate(time.Minute), 1)
	e.publishFixture(&fixture)
	sessions, err := e.events.ListSessions(ctx, e.master, fixture.event.ID)
	if err != nil || len(sessions) != 1 {
		t.Fatalf("sessions = %#v, err=%v", sessions, err)
	}
	onSession, err := e.events.CreateAttendance(ctx, e.master, fixture.event.ID, events.AttendanceInput{
		SessionID: &sessions[0].ID, PublicSignup: events.PublicSignupAnonymous,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	e.exec(`UPDATE event_sessions SET is_public = false WHERE id = $1`, sessions[0].ID)
	_, err = e.events.RegisterPublic(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.40"}, onSession.ID,
		events.PublicRegistrationInput{Anonymous: true}, nil)
	expectCode(t, err, "signup_unavailable", "registration on an internal programme item")

	whole, err := e.events.CreateAttendance(ctx, e.master, fixture.event.ID, events.AttendanceInput{
		PublicSignup: events.PublicSignupVerified,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	email := "repair.visitor@example.test"
	code := emailCode(t, e.events, fixture.event.PublicID, &email)
	input := events.PublicRegistrationInput{FirstName: "Repair", LastName: "Visitor", Email: &email, EmailCode: code}
	// The same code races for two registrations; exactly one gets through.
	results := make(chan error, 2)
	for _, ip := range []string{"203.0.113.41", "203.0.113.42"} {
		go func(ip string) {
			_, raceErr := e.events.RegisterPublic(ctx, fixture.event.PublicID, events.Caller{IP: ip}, whole.ID, input, nil)
			results <- raceErr
		}(ip)
	}
	succeeded := 0
	for range 2 {
		if raceErr := <-results; raceErr == nil {
			succeeded++
		}
	}
	if succeeded != 1 {
		t.Fatalf("registrations with one code = %d, want 1", succeeded)
	}
	assertCount(t, e.pool, `SELECT count(*) FROM event_attendees WHERE attendance_id = '`+whole.ID.String()+`'`, 1)
	var managementToken string
	{
		other := "repair.second@example.test"
		registered, regErr := e.events.RegisterPublic(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.43"}, whole.ID,
			events.PublicRegistrationInput{FirstName: "Second", LastName: "Visitor", Email: &other,
				EmailCode: emailCode(t, e.events, fixture.event.PublicID, &other)}, nil)
		if regErr != nil {
			t.Fatal(regErr)
		}
		managementToken = strings.SplitN(*registered.ManagementURL, "#token=", 2)[1]
	}

	e.transition(&fixture, events.EventStatusCancelled)
	expectCode(t, e.events.CancelPublicRegistration(ctx, managementToken, nil), "event_read_only", "cancel on a closed event")
	late := "repair.late@example.test"
	if got := emailCode(t, e.events, fixture.event.PublicID, &late); got == nil || *got != "" {
		t.Fatalf("code mailed for a closed event: %v", got)
	}
}

// A signup with a confirmed address is confirmed by e-mail in the language of the page, with a link that works; a
// failed delivery does not undo it, and an anonymous one mails nothing.
func TestEventSignupConfirmationEmail(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	fixture := e.newEventFixture("Lötabend", e.now.Add(48*time.Hour).Truncate(time.Minute), 3)
	e.publishFixture(&fixture)
	e.exec(`UPDATE event_shift_requirements SET public_signup = 'anonymous', is_public = true WHERE id = $1`, fixture.requirement)
	e.exec(`UPDATE events SET location = 'Internal place', public_title_en = 'Soldering night' WHERE id = $1`, fixture.event.ID)
	attendance, err := e.events.CreateAttendance(ctx, e.master, fixture.event.ID, events.AttendanceInput{
		PublicSignup: events.PublicSignupVerified,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	mailer := &codeMailer{}
	eventMailers.Store(e.events, mailer)
	const website = "https://website.example.test"
	caller := events.Caller{IP: "203.0.113.60", WebsiteAddress: website, Language: events.MailLanguageGerman}
	last := func() eventMail {
		t.Helper()
		if len(mailer.sent) == 0 {
			t.Fatal("nothing was mailed")
		}
		return mailer.sent[len(mailer.sent)-1]
	}

	email := "guest@example.test"
	if err = e.events.WithMailer(mailer).RequestEmailCode(ctx, fixture.event.PublicID, caller, email); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(last().Subject, " ist dein Code für ") {
		t.Fatalf("code mail = %+v", last())
	}
	code := mailer.code(email)
	registered, err := e.events.RegisterPublic(ctx, fixture.event.PublicID, caller, attendance.ID,
		events.PublicRegistrationInput{FirstName: "Lab", LastName: "Guest", Email: &email, EmailCode: &code}, nil)
	if err != nil || !registered.ConfirmationSent {
		t.Fatalf("registration = %#v, err=%v", registered, err)
	}
	message := last()
	if message.To != email || !strings.HasPrefix(message.Subject, "Du bist dabei: ") ||
		!strings.Contains(message.Text, "Platz absagen: "+*registered.ManagementURL+"\n") || !strings.Contains(message.Text, "Wann: ") ||
		!strings.HasPrefix(*registered.ManagementURL, website+"/events/registration/manage?lang=de#token=") ||
		strings.Contains(message.Text, "Internal") {
		t.Fatalf("confirmation = %+v", message)
	}
	if err = e.events.CancelPublicRegistration(ctx, strings.SplitN(*registered.ManagementURL, "#token=", 2)[1], nil); err != nil {
		t.Fatal(err)
	}

	// From the app's own page the mail is English and the link leads to the app.
	helper := "helper@example.test"
	input := events.AssignmentInput{
		ShiftID: fixture.shift.ID, RequirementID: fixture.requirement, FirstName: "Lab", LastName: "Helper",
		Email: &helper, EmailCode: emailCode(t, e.events, fixture.event.PublicID, &helper),
	}
	signup, err := e.events.SignupAnonymous(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.61"}, input, nil)
	if err != nil || !signup.ConfirmationSent {
		t.Fatalf("signup = %#v, err=%v", signup, err)
	}
	message = last()
	if !strings.HasPrefix(message.Subject, "You’re in: ") || !strings.Contains(message.Text, "Soldering night") ||
		!strings.Contains(message.Text, "Cancel my place: "+*signup.ManagementURL+"\n") || strings.Contains(message.Text, website) {
		t.Fatalf("confirmation = %+v", message)
	}

	count := len(mailer.sent)
	anonymous, err := e.events.SignupAnonymous(ctx, fixture.event.PublicID, caller, events.AssignmentInput{
		ShiftID: fixture.shift.ID, RequirementID: fixture.requirement, Anonymous: true,
	}, nil)
	if err != nil || anonymous.ConfirmationSent || len(mailer.sent) != count {
		t.Fatalf("anonymous signup = %#v, err=%v", anonymous, err)
	}

	failing := "failing@example.test"
	failingCode := emailCode(t, e.events, fixture.event.PublicID, &failing)
	mailer.fail = errors.New("server away")
	registered, err = e.events.RegisterPublic(ctx, fixture.event.PublicID, caller, attendance.ID,
		events.PublicRegistrationInput{FirstName: "Lab", LastName: "Guest", Email: &failing, EmailCode: failingCode}, nil)
	if err != nil || registered.ConfirmationSent || registered.ManagementURL == nil {
		t.Fatalf("registration with a failing mail server = %#v, err=%v", registered, err)
	}
}

// A shift saved without a name gets the next free "Shift N" of its event.
func TestEventShiftDefaultNames(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	start := e.now.Add(48 * time.Hour).Truncate(time.Minute)
	fixture := e.newEventFixture("Fair", start, 1)
	names := make([]string, 0, 3)
	for range 2 {
		shift, err := e.events.CreateShift(ctx, e.master, fixture.event.ID, events.ShiftInput{
			Name: "  ", StartsAt: start, EndsAt: start.Add(time.Hour), Status: "draft",
			Requirements: []events.RequirementInput{{Name: "Helper", RequiredCount: 1}},
		}, nil)
		if err != nil {
			t.Fatal(err)
		}
		names = append(names, shift.Name)
	}
	if names[0] != "Shift 1" || names[1] != "Shift 2" {
		t.Fatalf("default names = %v", names)
	}
}

// Confirming a draft event opens its draft shifts; other shift states stay as they are.
func TestEventConfirmOpensDraftShifts(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	start := e.now.Add(48 * time.Hour).Truncate(time.Minute)
	fixture := e.newEventFixture("Market", start, 1)
	draft, err := e.events.CreateShift(ctx, e.master, fixture.event.ID, events.ShiftInput{
		Name: "Setup", StartsAt: start, EndsAt: start.Add(time.Hour), Status: "draft",
		Requirements: []events.RequirementInput{{Name: "Helper", RequiredCount: 1}},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	closed, err := e.events.CreateShift(ctx, e.master, fixture.event.ID, events.ShiftInput{
		Name: "Backstage", StartsAt: start, EndsAt: start.Add(time.Hour), Status: "closed",
		Requirements: []events.RequirementInput{{Name: "Helper", RequiredCount: 1}},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	e.transition(&fixture, events.EventStatusConfirmed)
	shifts, err := e.events.ListShifts(ctx, e.master, fixture.event.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, shift := range shifts {
		switch shift.ID {
		case draft.ID:
			if shift.Status != events.ShiftStatusOpen {
				t.Fatalf("draft shift after confirm = %s", shift.Status)
			}
		case closed.ID:
			if shift.Status != events.ShiftStatusClosed {
				t.Fatalf("closed shift after confirm = %s", shift.Status)
			}
		}
	} // Completing closes signup on the open shifts.
	e.transition(&fixture, events.EventStatusCompleted)
	shifts, err = e.events.ListShifts(ctx, e.master, fixture.event.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, shift := range shifts {
		if shift.Status == events.ShiftStatusOpen {
			t.Fatalf("shift %s still open after completing", shift.Name)
		}
	}
}

// An eligible-only shift is listed only for members who could take one of its positions; planners always see it.
func TestEventEligibleOnlyShiftVisibility(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	start := e.now.Add(48 * time.Hour).Truncate(time.Minute)
	fixture := e.newEventFixture("Workshop night", start, 1)
	e.transition(&fixture, events.EventStatusConfirmed)
	trainingID := ids.New()
	e.exec(`INSERT INTO trainings(id,name) VALUES($1,'Soldering')`, trainingID)
	open, err := e.events.CreateShift(ctx, e.master, fixture.event.ID, events.ShiftInput{
		Name: "Door", StartsAt: start, EndsAt: start.Add(time.Hour), Status: "open",
		Requirements: []events.RequirementInput{{Name: "Helper", RequiredCount: 1}},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	limited, err := e.events.CreateShift(ctx, e.master, fixture.event.ID, events.ShiftInput{
		Name: "Soldering desk", StartsAt: start, EndsAt: start.Add(time.Hour), Status: "open", EligibleOnly: true,
		Requirements: []events.RequirementInput{{Name: "Tutor", RequiredCount: 1, TrainingIDs: []uuid.UUID{trainingID}}},
	}, nil)
	if err != nil || !limited.EligibleOnly {
		t.Fatalf("limited shift = %#v, err=%v", limited, err)
	}
	listed := func(principal authorization.Principal) map[uuid.UUID]bool {
		t.Helper()
		participation, err := e.events.Participation(ctx, principal, fixture.event.ID)
		if err != nil {
			t.Fatal(err)
		}
		result := map[uuid.UUID]bool{}
		for _, shift := range participation.Shifts {
			result[shift.ID] = true
		}
		return result
	}
	member := e.person("eligible-only-member", e.role("Eligible-only members", nil, authorization.EventsRead,
		authorization.EventsSignup).ID)
	if got := listed(member); !got[open.ID] || got[limited.ID] {
		t.Fatalf("member without training sees %v", got)
	}
	if got := listed(e.master); !got[limited.ID] {
		t.Fatalf("planner sees %v", got)
	}
	e.exec(`INSERT INTO training_records(person_id, training_id, status) VALUES($1,$2,'trained')`, member.PersonID, trainingID)
	if got := listed(member); !got[limited.ID] {
		t.Fatalf("member with training sees %v", got)
	}
}

// The event colour is a #rrggbb value, stored lower-case, and can be removed again.
func TestEventColor(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	fixture := e.newEventFixture("Colourful", e.now.Add(48*time.Hour).Truncate(time.Minute), 1)
	teal := "#005D5D"
	updated, err := e.events.Update(ctx, e.master, fixture.event.ID, events.EventInput{
		Name: fixture.event.Name, Color: &teal, ExpectedVersion: fixture.event.Version,
	}, nil)
	if err != nil || updated.Color == nil || *updated.Color != "#005d5d" {
		t.Fatalf("updated = %#v, err=%v", updated.Color, err)
	}
	bad := "red"
	_, err = e.events.Update(ctx, e.master, fixture.event.ID, events.EventInput{
		Name: fixture.event.Name, Color: &bad, ExpectedVersion: updated.Version,
	}, nil)
	expectCode(t, err, "validation_failed", "colour that is not #rrggbb")
	cleared, err := e.events.Update(ctx, e.master, fixture.event.ID, events.EventInput{
		Name: fixture.event.Name, ExpectedVersion: updated.Version,
	}, nil)
	if err != nil || cleared.Color != nil {
		t.Fatalf("cleared = %#v, err=%v", cleared.Color, err)
	}
}

// A registration open to people without an account takes them although helper signup is off for the event, and a
// member sees the registration in the participation view.
func TestEventRegistrationWithoutHelperSignup(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	fixture := e.newEventFixture("Monthly meeting", e.now.Add(48*time.Hour).Truncate(time.Minute), 1)
	e.transition(&fixture, events.EventStatusConfirmed)
	title, owner := fixture.event.Name, e.master.PersonID
	updated, err := e.events.Update(ctx, e.master, fixture.event.ID, events.EventInput{
		Name: fixture.event.Name, OwnerPersonID: &owner, PublicTitle: &title, ExpectedVersion: fixture.event.Version,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if fixture.event, err = e.events.SetPublished(ctx, e.master, fixture.event.ID, updated.Version, true, nil); err != nil {
		t.Fatal(err)
	}
	attendance, err := e.events.CreateAttendance(ctx, e.master, fixture.event.ID, events.AttendanceInput{
		PublicSignup: events.PublicSignupAnonymous,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	public, err := e.events.GetPublic(ctx, fixture.event.PublicID)
	if err != nil || public.PublicSignupEnabled || len(public.Attendance) != 1 || !public.Attendance[0].Open {
		t.Fatalf("public = %#v, err=%v", public.Attendance, err)
	}
	if _, err = e.events.RegisterPublic(ctx, fixture.event.PublicID, events.Caller{IP: "203.0.113.40"}, attendance.ID,
		events.PublicRegistrationInput{Anonymous: true}, nil); err != nil {
		t.Fatal(err)
	}
	member := e.person("meeting-member", e.role("Meeting members", nil, authorization.EventsRead,
		authorization.EventsSignup).ID)
	participation, err := e.events.Participation(ctx, member, fixture.event.ID)
	if err != nil || len(participation.Attendance) != 1 || participation.Attendance[0].ID != attendance.ID {
		t.Fatalf("participation attendance = %#v, err=%v", participation.Attendance, err)
	}
}

// Organizers pin an event to the dashboard; members see the pin in the participation view, and an update without
// the field keeps it. Only events.manage may pin.
func TestEventPinnedToDashboard(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	fixture := e.newEventFixture("Pinned party", e.now.Add(48*time.Hour).Truncate(time.Minute), 1)
	e.transition(&fixture, events.EventStatusConfirmed)
	on, off := true, false
	pinned, err := e.events.Update(ctx, e.master, fixture.event.ID, events.EventInput{
		Name: fixture.event.Name, Pinned: &on, ExpectedVersion: fixture.event.Version,
	}, nil)
	if err != nil || !pinned.Pinned {
		t.Fatalf("pinned = %v, err=%v", pinned.Pinned, err)
	}
	kept, err := e.events.Update(ctx, e.master, fixture.event.ID, events.EventInput{
		Name: "Pinned party 2", ExpectedVersion: pinned.Version,
	}, nil)
	if err != nil || !kept.Pinned {
		t.Fatalf("kept = %v, err=%v", kept.Pinned, err)
	}
	member := e.person("pin-member", e.role("Pin members", nil, authorization.EventsRead,
		authorization.EventsSignup).ID)
	participation, err := e.events.Participation(ctx, member, fixture.event.ID)
	if err != nil || !participation.EventPinned {
		t.Fatalf("participation pinned = %v, err=%v", participation.EventPinned, err)
	}
	_, err = e.events.Update(ctx, member, fixture.event.ID, events.EventInput{
		Name: kept.Name, Pinned: &off, ExpectedVersion: kept.Version,
	}, nil)
	expectCode(t, err, "permission_denied", "member unpinning")
	unpinned, err := e.events.Update(ctx, e.master, fixture.event.ID, events.EventInput{
		Name: kept.Name, Pinned: &off, ExpectedVersion: kept.Version,
	}, nil)
	if err != nil || unpinned.Pinned {
		t.Fatalf("unpinned = %v, err=%v", unpinned.Pinned, err)
	}
}

func manyIDs(count int) []uuid.UUID {
	result := make([]uuid.UUID, count)
	for i := range result {
		result[i] = ids.New()
	}
	return result
}

// Inviting by name and by role notifies each person once through event_invitation, skips people invited before and
// shows the invitation in their participation view. Only planners may invite and see who is invited.
func TestEventInvitations(t *testing.T) {
	e := newStaffingEnv(t)
	ctx := testContext(t)
	emitter := notifyrules.NewSystemEvents(notifyrules.NewDispatcher(e.pool, time.UTC))
	service, err := events.NewService(e.pool, config.Config{MakerspaceTimeZone: "Europe/Vienna"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	service.WithNotifications(emitter)
	fixture := e.newEventFixture("Christmas party", e.now.Add(72*time.Hour).Truncate(time.Minute), 1)
	e.transition(&fixture, events.EventStatusConfirmed)
	// The registration is for a role nobody invited holds: the invitation stands in for it.
	vip := e.role("Party VIPs", nil, authorization.EventsRead)
	shiftID := fixture.shift.ID
	attendance, err := service.CreateAttendance(ctx, e.master, fixture.event.ID, events.AttendanceInput{
		ShiftID: &shiftID, EligibilityMode: events.EligibilityRoles, RoleIDs: []uuid.UUID{vip.ID},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	target := attendance.ID

	helpers := e.role("Party helpers", nil, authorization.EventsRead, authorization.EventsSignup)
	byRole := e.person("invite-by-role", helpers.ID)
	alsoByName := e.person("invite-both", helpers.ID)
	readers := e.role("Party outsiders", nil, authorization.EventsRead, authorization.EventsSignup)
	outsider := e.person("invite-outsider", readers.ID)
	guest := e.person("invite-guest", readers.ID)
	// Holds an invited role but cannot see events: left out of a role invitation, refused by name.
	crew := e.role("Party crew", nil, authorization.EventsSignup)
	blind := e.person("invite-blind", crew.ID)
	staffer := e.person("invite-staffer", e.role("Party staffing", nil, authorization.EventsRead,
		authorization.EventsStaffingManage).ID)

	var category uuid.UUID
	if err := e.pool.QueryRow(ctx, `SELECT id FROM notification_categories WHERE key = 'service'`).Scan(&category); err != nil {
		t.Fatal(err)
	}
	if _, err := notifyrules.NewService(e.pool).CreateRule(ctx, e.master, notifyrules.RuleInput{
		Name: "Invitations", Enabled: true, CategoryID: &category,
		Definition: notifyrules.Definition{
			Trigger:    notifyrules.TriggerDef{Type: notifyrules.TriggerEvent, Event: "event_invitation"},
			Conditions: notifyrules.ConditionSet{Mode: notifyrules.ModeAll},
			Actions: []notifyrules.Action{{
				Channel: notifyrules.ChannelInApp, Recipients: []string{"self"},
				Title: "You're invited to {event} {item}", Body: "{by}: {message}",
			}},
		},
	}, nil); err != nil {
		t.Fatal(err)
	}
	inbox := func(p authorization.Principal) int {
		var n int
		if err := e.pool.QueryRow(ctx, `SELECT count(*) FROM inbox_recipients r JOIN inbox_notifications n
			ON n.id = r.notification_id WHERE r.account_id = $1 AND n.kind = 'rule'`, p.AccountID).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	invite := func(p authorization.Principal, eventID uuid.UUID, input events.InvitationInput) (
		events.InvitationResult, error,
	) {
		if input.AttendanceID == uuid.Nil {
			input.AttendanceID = target
		}
		return service.Invite(ctx, p, eventID, input, nil)
	}

	// Not eligible before the invitation.
	_, err = service.Register(ctx, byRole, fixture.event.ID, target, nil)
	expectCode(t, err, "person_not_eligible", "registering uninvited")

	message := "Come along!"
	_, err = invite(byRole, fixture.event.ID, events.InvitationInput{RoleIDs: []uuid.UUID{helpers.ID}})
	expectCode(t, err, "permission_denied", "a helper inviting")
	draft := e.newEventFixture("Draft party", e.now.Add(96*time.Hour).Truncate(time.Minute), 1)
	_, err = invite(e.master, draft.event.ID, events.InvitationInput{RoleIDs: []uuid.UUID{helpers.ID}})
	expectCode(t, err, "validation_failed", "inviting to a draft")
	_, err = invite(e.master, fixture.event.ID, events.InvitationInput{
		AttendanceID: ids.New(), RoleIDs: []uuid.UUID{helpers.ID},
	})
	expectCode(t, err, "validation_failed", "inviting to a registration of another event")
	_, err = invite(e.master, fixture.event.ID, events.InvitationInput{PersonIDs: []uuid.UUID{blind.PersonID}})
	expectCode(t, err, "validation_failed", "inviting by name someone who cannot see events")
	var masterRole uuid.UUID
	if err := e.pool.QueryRow(ctx, `SELECT id FROM roles WHERE system_key = 'master'`).Scan(&masterRole); err != nil {
		t.Fatal(err)
	}
	_, err = invite(e.master, fixture.event.ID, events.InvitationInput{RoleIDs: []uuid.UUID{masterRole}})
	expectCode(t, err, "validation_failed", "inviting the master role")
	// Membership roles carry a system key too and can be invited.
	var trainee uuid.UUID
	if err := e.pool.QueryRow(ctx, `SELECT id FROM roles WHERE system_key = 'trainee'`).Scan(&trainee); err != nil {
		t.Fatal(err)
	}
	if _, err = invite(e.master, fixture.event.ID, events.InvitationInput{RoleIDs: []uuid.UUID{trainee}}); err != nil {
		t.Fatalf("inviting the trainee role: %v", err)
	}

	// The preview names who would be invited, tells nobody and matches what is sent.
	both := events.InvitationInput{
		AttendanceID: target, PersonIDs: []uuid.UUID{alsoByName.PersonID}, RoleIDs: []uuid.UUID{helpers.ID, crew.ID},
	}
	preview := func(p authorization.Principal, input events.InvitationInput) (events.InvitationPreview, error) {
		return service.PreviewInvitation(ctx, p, fixture.event.ID, input)
	}
	before, err := preview(staffer, both)
	if err != nil || len(before.People) != 2 || before.AlreadyInvited != 0 || before.WithoutAccess != 1 {
		t.Fatalf("preview = %#v, err=%v", before, err)
	}
	// Who may read people gets the address too, which tells equal names apart.
	namesake, err := preview(e.master, events.InvitationInput{
		AttendanceID: target, PersonIDs: []uuid.UUID{byRole.PersonID},
	})
	if err != nil || len(namesake.People) != 1 || namesake.People[0].Email == nil {
		t.Fatalf("preview for a reader of people = %#v, err=%v", namesake, err)
	}
	for _, person := range before.People {
		if person.PersonID != byRole.PersonID && person.PersonID != alsoByName.PersonID {
			t.Fatalf("preview names %#v", person)
		}
	}
	if inbox(byRole) != 0 {
		t.Fatal("the preview told someone")
	}
	_, err = preview(byRole, both)
	expectCode(t, err, "permission_denied", "a helper previewing an invitation")
	_, err = service.PreviewInvitation(ctx, e.master, draft.event.ID, both)
	expectCode(t, err, "validation_failed", "previewing an invitation to a draft")
	_, err = preview(e.master, events.InvitationInput{AttendanceID: ids.New(), RoleIDs: both.RoleIDs})
	expectCode(t, err, "validation_failed", "previewing a registration of another event")
	_, err = preview(e.master, events.InvitationInput{AttendanceID: target, RoleIDs: []uuid.UUID{masterRole}})
	expectCode(t, err, "validation_failed", "previewing the master role")
	_, err = preview(e.master, events.InvitationInput{AttendanceID: target, PersonIDs: []uuid.UUID{blind.PersonID}})
	expectCode(t, err, "validation_failed", "previewing someone who cannot see events")

	// Whoever is left out is neither invited nor told, whether reached by role or by name.
	none, err := invite(e.master, fixture.event.ID, events.InvitationInput{
		PersonIDs: both.PersonIDs, RoleIDs: both.RoleIDs,
		ExcludedPersonIDs: []uuid.UUID{byRole.PersonID, alsoByName.PersonID},
	})
	if err != nil || none.Invited != 0 || none.AlreadyInvited != 0 || inbox(byRole) != 0 || inbox(alsoByName) != 0 {
		t.Fatalf("everybody left out = %#v, err=%v", none, err)
	}
	_, err = invite(e.master, fixture.event.ID, events.InvitationInput{
		RoleIDs: both.RoleIDs, ExcludedPersonIDs: manyIDs(events.MaxInvitationExclusions + 1),
	})
	expectCode(t, err, "validation_failed", "leaving out too many people")
	if left, err := preview(e.master, both); err != nil || len(left.People) != 2 {
		t.Fatalf("preview after leaving everybody out = %#v, err=%v", left, err)
	}

	result, err := invite(e.master, fixture.event.ID, events.InvitationInput{
		PersonIDs: both.PersonIDs, RoleIDs: both.RoleIDs, Message: &message,
	})
	if err != nil || result.Invited != 2 || result.AlreadyInvited != 0 || result.WithoutAccess != 1 {
		t.Fatalf("result = %#v, err=%v", result, err)
	}
	if inbox(byRole) != 1 || inbox(alsoByName) != 1 || inbox(outsider) != 0 || inbox(blind) != 0 {
		t.Fatalf("inbox: by role %d, by name %d, outsider %d, blind %d",
			inbox(byRole), inbox(alsoByName), inbox(outsider), inbox(blind))
	}
	after, err := preview(e.master, both)
	if err != nil || len(after.People) != 0 || after.AlreadyInvited != 2 || after.WithoutAccess != 1 {
		t.Fatalf("preview after inviting = %#v, err=%v", after, err)
	}
	// The notification leads to the invitation, not just to the event.
	var link string
	if err := e.pool.QueryRow(ctx, `SELECT n.link FROM inbox_recipients r JOIN inbox_notifications n
		ON n.id = r.notification_id WHERE r.account_id = $1 AND n.kind = 'rule'`, byRole.AccountID).Scan(&link); err != nil {
		t.Fatal(err)
	}
	if want := "/events/" + fixture.event.ID.String() + "?invitation=" + target.String(); link != want {
		t.Fatalf("link = %q, want %q", link, want)
	}
	// Staffing alone is enough to invite.
	staffed, err := invite(staffer, fixture.event.ID, events.InvitationInput{
		PersonIDs: []uuid.UUID{guest.PersonID, outsider.PersonID}, ExcludedPersonIDs: []uuid.UUID{outsider.PersonID},
	})
	if err != nil || staffed.Invited != 1 || inbox(guest) != 1 {
		t.Fatalf("staffer invite = %#v, guest inbox %d, err=%v", staffed, inbox(guest), err)
	}
	// Inviting the role again tells nobody twice.
	again, err := invite(e.master, fixture.event.ID, events.InvitationInput{RoleIDs: []uuid.UUID{helpers.ID}})
	if err != nil || again.Invited != 0 || again.AlreadyInvited != 2 || inbox(byRole) != 1 {
		t.Fatalf("again = %#v, inbox %d, err=%v", again, inbox(byRole), err)
	}
	_, err = service.ListInvitations(ctx, byRole, fixture.event.ID)
	expectCode(t, err, "permission_denied", "a helper listing invitations")

	participation, err := service.Participation(ctx, byRole, fixture.event.ID)
	if err != nil || !participation.Invited {
		t.Fatalf("invited = %v, err=%v", participation.Invited, err)
	}
	for _, item := range participation.Attendance {
		if item.ID == target && (item.Invitation == nil || *item.Invitation != events.InvitationPending ||
			item.MissingRoles) {
			t.Fatalf("invited registration = %#v", item)
		}
	}
	other, err := service.Participation(ctx, outsider, fixture.event.ID)
	if err != nil || other.Invited {
		t.Fatalf("outsider invited = %v, err=%v", other.Invited, err)
	}
	_, err = service.Register(ctx, outsider, fixture.event.ID, target, nil)
	expectCode(t, err, "person_not_eligible", "registering uninvited")

	// Accepting is registering, past the role rule; declining is recorded, and cancelling counts as declining.
	attendee, err := service.Register(ctx, byRole, fixture.event.ID, target, nil)
	if err != nil {
		t.Fatalf("invited registration: %v", err)
	}
	expectCode(t, service.DeclineInvitation(ctx, byRole, fixture.event.ID, target, nil), "already_registered",
		"declining while registered")
	if err := service.DeclineInvitation(ctx, guest, fixture.event.ID, target, nil); err != nil {
		t.Fatal(err)
	}
	expectCode(t, service.DeclineInvitation(ctx, outsider, fixture.event.ID, target, nil), "not_found",
		"declining without an invitation")
	responses := func() map[uuid.UUID]events.InvitationResponse {
		list, err := service.ListInvitations(ctx, e.master, fixture.event.ID)
		if err != nil {
			t.Fatal(err)
		}
		result := map[uuid.UUID]events.InvitationResponse{}
		for _, item := range list {
			if item.AttendanceID != target {
				t.Fatalf("invitation %#v for another registration", item)
			}
			if item.PersonID == byRole.PersonID && item.RoleID == nil {
				t.Fatalf("role holder without role: %#v", item)
			}
			if item.PersonID == alsoByName.PersonID && item.RoleID != nil {
				t.Fatalf("named person with role: %#v", item)
			}
			result[item.PersonID] = item.Response
		}
		return result
	}
	got := responses()
	if got[byRole.PersonID] != events.InvitationAccepted || got[guest.PersonID] != events.InvitationDeclined ||
		got[alsoByName.PersonID] != events.InvitationPending {
		t.Fatalf("responses = %#v", got)
	}
	if err := service.CancelAttendee(ctx, byRole, fixture.event.ID, attendee.ID, nil); err != nil {
		t.Fatal(err)
	}
	if got = responses(); got[byRole.PersonID] != events.InvitationDeclined {
		t.Fatalf("after cancelling: %#v", got)
	}
	// Registering after declining answers yes after all.
	if _, err := service.Register(ctx, guest, fixture.event.ID, target, nil); err != nil {
		t.Fatal(err)
	}
	if got = responses(); got[guest.PersonID] != events.InvitationAccepted {
		t.Fatalf("after registering: %#v", got)
	}

	list, err := service.ListInvitations(ctx, e.master, fixture.event.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range list {
		if item.PersonID == alsoByName.PersonID {
			expectCode(t, service.DeleteInvitation(ctx, outsider, fixture.event.ID, item.ID, nil), "permission_denied",
				"a reader withdrawing an invitation")
			if err := service.DeleteInvitation(ctx, e.master, fixture.event.ID, item.ID, nil); err != nil {
				t.Fatal(err)
			}
		}
	}
	if participation, err = service.Participation(ctx, alsoByName, fixture.event.ID); err != nil ||
		participation.Invited {
		t.Fatalf("after withdrawing: invited = %v, err=%v", participation.Invited, err)
	}
	e.transition(&fixture, events.EventStatusCompleted)
	_, err = preview(e.master, both)
	expectCode(t, err, "event_read_only", "previewing an invitation to a completed event")
	for _, item := range list {
		if item.PersonID == guest.PersonID {
			if err := service.DeleteInvitation(ctx, e.master, fixture.event.ID, item.ID, nil); err == nil {
				t.Fatal("withdrawing an invitation of a completed event succeeded")
			}
		}
	}
}
