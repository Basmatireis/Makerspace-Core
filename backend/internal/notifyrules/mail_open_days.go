package notifyrules

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
	notifyrulesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/roles"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/staffing"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// openDayMailKind says what a mail about an open day is for, which decides the facts it shows.
type openDayMailKind string

const (
	openDayReminder   openDayMailKind = "reminder"
	openDaySignup     openDayMailKind = "signup"
	openDayPlaceFreed openDayMailKind = "place_freed"
	openDayAssigned   openDayMailKind = "assigned"
	openDayUnassigned openDayMailKind = "unassigned"
	openDayMoved      openDayMailKind = "moved"
	openDaySlotGone   openDayMailKind = "slot_gone"
	openDayCalledOff  openDayMailKind = "called_off"
	openDaysOpen      openDayMailKind = "period_opens"
	openDaysChanged   openDayMailKind = "period_changed"
)

// openDayMailKinds are the mails of the triggers about a person's own staffing.
var openDayMailKinds = map[OpenDayChangeKind]openDayMailKind{
	OpenDayAssignedByOther: openDayAssigned, OpenDayUnassignedByOther: openDayUnassigned,
	OpenDayTimeslotChanged: openDayMoved, OpenDayTimeslotRemoved: openDaySlotGone, OpenDayCancelled: openDayCalledOff,
}

// OpenDayMail names the open day a mail is about. Who is there, what is free and how each recipient stands in the
// semester is loaded when the mail is queued, so a delayed mail is up to date and nothing about people is kept meanwhile.
type OpenDayMail struct {
	Kind     openDayMailKind `json:"kind"`
	PeriodID uuid.UUID       `json:"periodId"`
	// OpenDayID is zero for a mail about a period, or an open day that no longer exists.
	OpenDayID uuid.UUID `json:"openDayId"`
	// Slots are the recipient's timeslots that changed, or the timeslot with the freed place.
	Slots []OpenDaySlot `json:"slots,omitempty"`
}

// openDayFacts are the parts of a mail about an open day that differ from person to person.
type openDayFacts struct {
	tone           notifications.Tone
	note, footnote string
	facts          []notifications.Fact
	action         notifications.Action
}

type clockSpan struct{ from, to time.Time }

type openDaySlotFacts struct {
	id   uuid.UUID
	span clockSpan
	free int
	team []notifyrulesdb.ListOpenDaySlotPeopleRow
}

// openDayMailData is everything the mails of one open day draw on.
type openDayMailData struct {
	input    OpenDayMail
	now      time.Time
	location *time.Location
	// day is nil when the open day no longer exists.
	day      *notifyrulesdb.GetOpenDayMailFactsRow
	slots    []openDaySlotFacts
	next     map[uuid.UUID]clockSpan
	semester map[uuid.UUID]semesterFact
	period   staffing.Semester
	schedule notifyrulesdb.GetPeriodScheduleFactsRow
}

// semesterFact is how a person stands in the period of the open day.
type semesterFact struct {
	done, minimum int
	unit          string
}

func (f semesterFact) amount(count int) string {
	if count == 1 {
		return "1 " + f.unit
	}
	return fmt.Sprintf("%d %ss", count, f.unit)
}

func (f semesterFact) String() string {
	switch {
	case f.minimum == 0:
		return ""
	case f.done > f.minimum:
		return fmt.Sprintf("%s, minimum of %d reached", f.amount(f.done), f.minimum)
	case f.done == f.minimum:
		return fmt.Sprintf("%d of %s, minimum reached", f.done, f.amount(f.minimum))
	default:
		return fmt.Sprintf("%d of %s, %d more to go", f.done, f.amount(f.minimum), f.minimum-f.done)
	}
}

// openDayFacts loads the open day once and writes the facts for each person.
func (d *Dispatcher) openDayFacts(
	ctx context.Context,
	q *store,
	input OpenDayMail,
	people []uuid.UUID,
) (map[uuid.UUID]openDayFacts, error) {
	data, err := d.loadOpenDayMail(ctx, q, input, people)
	if err != nil {
		return nil, fmt.Errorf("load open day for mails: %w", err)
	}
	facts := make(map[uuid.UUID]openDayFacts, len(people))
	for _, person := range people {
		facts[person] = data.forPerson(person)
	}
	return facts, nil
}

func (d *Dispatcher) loadOpenDayMail(
	ctx context.Context,
	q *store,
	input OpenDayMail,
	people []uuid.UUID,
) (*openDayMailData, error) {
	data := &openDayMailData{input: input, now: d.now(), location: d.location, next: map[uuid.UUID]clockSpan{}}
	if input.OpenDayID != uuid.Nil {
		day, err := q.GetOpenDayMailFacts(ctx, input.OpenDayID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		if err == nil {
			data.day = &day
		}
		if err = data.loadSlots(ctx, q); err != nil {
			return nil, err
		}
	}
	if input.Kind == openDayUnassigned || input.Kind == openDayCalledOff {
		duties, err := q.ListNextDuties(ctx, notifyrulesdb.ListNextDutiesParams{PersonIds: uuidStrings(people), Now: data.now})
		if err != nil {
			return nil, err
		}
		for _, duty := range duties {
			data.next[duty.PersonID] = clockSpan{duty.StartsAt, duty.EndsAt}
		}
	}
	if input.Kind == openDaysOpen || input.Kind == openDaysChanged {
		schedule, err := q.GetPeriodScheduleFacts(ctx, input.PeriodID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		data.schedule = schedule
	}
	if err := d.loadSemester(ctx, q, data, people); err != nil {
		return nil, err
	}
	return data, nil
}

func (m *openDayMailData) loadSlots(ctx context.Context, q *store) error {
	places, err := q.ListOpenDaySlotPlaces(ctx, m.input.OpenDayID)
	if err != nil {
		return err
	}
	team, err := q.ListOpenDaySlotPeople(ctx, m.input.OpenDayID)
	if err != nil {
		return err
	}
	for _, place := range places {
		slot := openDaySlotFacts{id: place.ID, span: clockSpan{place.StartsAt, place.EndsAt}, free: int(place.Free)}
		for _, member := range team {
			if member.TimeslotID == place.ID {
				slot.team = append(slot.team, member)
			}
		}
		m.slots = append(m.slots, slot)
	}
	return nil
}

// loadSemester counts with the staffing package's own rules, so mails and staffing pages agree.
func (d *Dispatcher) loadSemester(ctx context.Context, q *store, data *openDayMailData, people []uuid.UUID) error {
	data.semester = make(map[uuid.UUID]semesterFact, len(people))
	reader := staffing.NewReader(q.db, d.location)
	rules, err := reader.Rules(ctx)
	if err != nil {
		return err
	}
	if data.period, err = reader.SemesterOf(ctx, rules, data.input.PeriodID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	}
	counts, err := reader.Counts(ctx, rules, &data.period, data.now, nil)
	if err != nil {
		return err
	}
	minimums, err := reader.Minimums(ctx, rules, &data.period, nil)
	if err != nil {
		return err
	}
	memberships, err := q.ListMembershipsOfPeople(ctx, uuidStrings(people))
	if err != nil {
		return err
	}
	unit := "timeslot"
	if rules.CountBy == staffing.CountByOpenDay {
		unit = "open day"
	}
	for _, row := range memberships {
		membership := roles.Membership(row.Membership)
		if staffing.KindOf(membership) == nil {
			continue
		}
		held := counts[row.PersonID]
		data.semester[row.PersonID] = semesterFact{
			done: held.Staffed + held.Booked, minimum: minimums.For(row.PersonID, membership).Value, unit: unit,
		}
	}
	return nil
}

func (m *openDayMailData) date(moment time.Time) string {
	return moment.In(m.location).Format("Mon 2 Jan 2006")
}

func (m *openDayMailData) clock(span clockSpan) string {
	return clockRange(span.from, span.to, m.location)
}

// clocks lists the times of several timeslots; back to back ones read as one.
func (m *openDayMailData) clocks(spans []clockSpan) string {
	var texts []string
	for index := 0; index < len(spans); index++ {
		span := spans[index]
		for index+1 < len(spans) && spans[index+1].from.Equal(span.to) {
			index++
			span.to = spans[index].to
		}
		texts = append(texts, m.clock(span))
	}
	return strings.Join(texts, ", ")
}

// note is the end of the subject: the day and the times.
func (m *openDayMailData) note(spans []clockSpan) string {
	if len(spans) == 0 {
		return ""
	}
	return spans[0].from.In(m.location).Format("Mon 2 Jan") + ", " + m.clocks(spans)
}

func (m *openDayMailData) changed() []clockSpan {
	spans := make([]clockSpan, 0, len(m.input.Slots))
	for _, slot := range m.input.Slots {
		spans = append(spans, clockSpan{slot.StartsAt, slot.EndsAt})
	}
	return spans
}

func (m *openDayMailData) own(person uuid.UUID) (spans []clockSpan, kind string) {
	for _, slot := range m.slots {
		for _, member := range slot.team {
			if member.PersonID == person {
				spans, kind = append(spans, slot.span), member.Kind
			}
		}
	}
	return spans, kind
}

func memberName(member notifyrulesdb.ListOpenDaySlotPeopleRow) string {
	name := personName(member.FirstName, member.LastName)
	if member.Kind == "trainee" {
		name += " (trainee)"
	}
	return name
}

// beside are the others in the timeslots that overlap the spans.
func (m *openDayMailData) beside(person uuid.UUID, spans []clockSpan) []string {
	names, seen := []string{}, map[uuid.UUID]bool{person: true}
	for _, slot := range m.slots {
		for _, span := range spans {
			if !slot.span.from.Before(span.to) || !span.from.Before(slot.span.to) {
				continue
			}
			for _, member := range slot.team {
				if !seen[member.PersonID] {
					seen[member.PersonID] = true
					names = append(names, memberName(member))
				}
			}
		}
	}
	if len(names) == 0 {
		return []string{"Nobody else yet"}
	}
	return names
}

func freePlaces(count int) string {
	if count == 1 {
		return "1 supervisor place free"
	}
	return fmt.Sprintf("%d supervisor places free", count)
}

// plan lists every timeslot with its people and, when asked for, its free places.
func (m *openDayMailData) plan(person uuid.UUID, free bool) []notifications.Fact {
	facts := make([]notifications.Fact, 0, len(m.slots))
	for _, slot := range m.slots {
		fact := notifications.Fact{Label: m.clock(slot.span)}
		if free && slot.free > 0 {
			fact.Lines = append(fact.Lines, notifications.FactLine{Text: freePlaces(slot.free), Bold: true})
		}
		for _, member := range slot.team {
			line := notifications.FactLine{Text: memberName(member)}
			if member.PersonID == person {
				line = notifications.FactLine{Text: "You", Bold: true}
			}
			fact.Lines = append(fact.Lines, line)
		}
		if len(slot.team) == 0 {
			fact.Lines = append(fact.Lines, notifications.FactLine{Text: "Nobody signed up"})
		}
		facts = append(facts, fact)
	}
	return facts
}

func (m *openDayMailData) dayLink() string {
	link := "/open-days/" + m.input.PeriodID.String()
	if m.day != nil {
		link += "/days/" + m.input.OpenDayID.String()
	}
	return link
}

func (m *openDayMailData) forPerson(person uuid.UUID) openDayFacts {
	result := openDayFacts{
		tone: notifications.ToneTeam, action: notifications.Action{Label: "View open day", URL: m.dayLink()},
	}
	add := func(facts ...notifications.Fact) {
		for _, fact := range facts {
			if len(fact.Lines) > 0 {
				result.facts = append(result.facts, fact)
			}
		}
	}
	semester := notifications.NewFact("Semester", m.semester[person].String())
	openDay := func(label string) notifications.Fact {
		if m.day == nil {
			return notifications.Fact{}
		}
		return notifications.NewFact(label, m.clock(clockSpan{m.day.StartsAt, m.day.EndsAt}))
	}
	another := notifications.Action{Label: "Choose another timeslot", URL: "/open-days/" + m.input.PeriodID.String()}
	spans := m.changed()
	result.note = m.note(spans)
	var date notifications.Fact
	if len(spans) > 0 {
		date = notifications.BoldFact("Day", m.date(spans[0].from))
	}
	switch m.input.Kind {
	case openDaysOpen, openDaysChanged:
		m.periodFacts(person, &result, add)
	case openDayReminder, openDaySignup:
		m.reminderFacts(person, &result, add, openDay("Open day"), semester)
	case openDayPlaceFreed:
		result.action.Label = "Take the place"
		if mine, _ := m.own(person); len(mine) > 0 {
			result.action.Label = "View open day"
		}
		add(date, notifications.BoldFact("Free place", m.clocks(spans), "Supervisor"),
			notifications.NewFact("With you", m.beside(person, spans)...), semester)
	case openDayAssigned:
		result.footnote = "Doesn’t suit you? Leave the open day in the app, so that someone else can take over."
		add(date, notifications.BoldFact("Your time", m.clocks(spans)), m.place(person), openDay("Open day"),
			notifications.NewFact("With you", m.beside(person, spans)...), semester)
	case openDayMoved:
		result.tone = notifications.ToneProblem
		result.footnote = "Doesn’t suit you? Leave the open day in the app, so that someone else can take over."
		before := make([]clockSpan, 0, len(spans))
		for _, slot := range m.input.Slots {
			before = append(before, clockSpan{slot.WasStartsAt, slot.WasEndsAt})
		}
		add(date, notifications.BoldFact("New time", m.clocks(spans)), m.before(spans, before), m.place(person),
			notifications.NewFact("With you", m.beside(person, spans)...))
	case openDaySlotGone:
		result.tone = notifications.ToneProblem
		add(date, notifications.StruckFact("Your time", m.clocks(spans)), openDay("Open day now"), m.stillFree(), semester)
	case openDayUnassigned, openDayCalledOff:
		result.tone, result.action = notifications.ToneProblem, another
		if len(spans) > 0 {
			add(notifications.StruckFact("Day", m.date(spans[0].from)), notifications.StruckFact("Your time", m.clocks(spans)))
		}
		if next, ok := m.next[person]; ok {
			add(notifications.NewFact("Next duty", m.date(next.from), m.clock(next)))
		}
		add(semester)
	}
	return result
}

// before are the times a duty had; the day is named when it moved to another one.
func (m *openDayMailData) before(now, was []clockSpan) notifications.Fact {
	text := m.clocks(was)
	if m.date(now[0].from) != m.date(was[0].from) {
		text = m.note(was)
	}
	return notifications.StruckFact("Before", text)
}

func (m *openDayMailData) place(person uuid.UUID) notifications.Fact {
	_, kind := m.own(person)
	return notifications.NewFact("Your place", capitalize(kind))
}

func (m *openDayMailData) stillFree() notifications.Fact {
	fact := notifications.Fact{Label: "Still free"}
	for _, slot := range m.slots {
		if slot.free > 0 {
			fact.Lines = append(fact.Lines, notifications.FactLine{
				Text: m.clock(slot.span) + ", " + strings.TrimSuffix(freePlaces(slot.free), " free"),
			})
		}
	}
	return fact
}

// reminderFacts are for a rule before or after an open day, and for a sign-up: people on duty see their own time, the
// others which places are free.
func (m *openDayMailData) reminderFacts(
	person uuid.UUID,
	result *openDayFacts,
	add func(...notifications.Fact),
	openDay, semester notifications.Fact,
) {
	if m.day == nil {
		return
	}
	whole := []clockSpan{{m.day.StartsAt, m.day.EndsAt}}
	upcoming := m.day.StartsAt.After(m.now)
	mine, _ := m.own(person)
	add(notifications.BoldFact("Day", m.date(m.day.StartsAt)))
	if len(mine) > 0 {
		result.note = m.note(mine)
		if upcoming && m.input.Kind == openDayReminder {
			result.footnote = "Can’t make it? Leave the open day in the app, so that someone else can take over."
		}
		add(notifications.BoldFact("Your time", m.clocks(mine)), openDay)
		add(m.plan(person, false)...)
		add(semester)
		return
	}
	result.note = m.note(whole)
	free := false
	for _, slot := range m.slots {
		free = free || slot.free > 0
	}
	add(m.plan(person, upcoming)...)
	if !upcoming || !free || m.semester[person].unit == "" || m.input.Kind != openDayReminder {
		return
	}
	result.tone, result.action.Label = notifications.ToneProblem, "Take a timeslot"
	add(semester)
}

func (m *openDayMailData) periodFacts(person uuid.UUID, result *openDayFacts, add func(...notifications.Fact)) {
	if m.period.ID == uuid.Nil {
		return
	}
	result.note = m.period.Name
	result.action = notifications.Action{Label: "View the schedule", URL: "/open-days/" + m.input.PeriodID.String()}
	days := fmt.Sprintf("%d", m.schedule.Days)
	if m.schedule.Days > 0 {
		days += ", first on " + m.schedule.FirstStartsAt.In(m.location).Format("Mon 2 Jan")
	}
	period := notifications.NewFact("Period", m.period.StartsOn.Format("2 Jan 2006")+" – "+m.period.EndsOn.Format("2 Jan 2006"))
	if m.input.Kind == openDaysChanged {
		add(period, notifications.NewFact("Open days", days))
		return
	}
	result.action.Label = "Choose timeslots"
	add(notifications.BoldFact("Sign up by", m.period.SignUpBy.Format("Mon 2 Jan 2006")), period,
		notifications.NewFact("Open days", days))
	standing := m.semester[person]
	if standing.minimum > 0 {
		have := "None yet"
		if standing.done > 0 {
			have = standing.amount(standing.done)
		}
		add(notifications.NewFact("You need", "At least "+standing.amount(standing.minimum)), notifications.NewFact("You have", have))
	}
}
