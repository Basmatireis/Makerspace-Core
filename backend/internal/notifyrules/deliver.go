package notifyrules

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	notifyrulesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
)

// statusSkippedOffline marks a person whose in-app notification was left out because it is for online accounts only
// and the person had none.
// onlineWindow is how recently an account must have polled with a visible tab to count as online.
const onlineWindow = 2 * time.Minute

const statusSkippedOffline = "skipped_offline"

// statusSkippedNoDevice marks a person who has push notifications on nowhere.
const statusSkippedNoDevice = "skipped_no_device"

// statusWaiting marks a person whose in-app notification waits until the person opens the application.
const statusWaiting = "waiting"

// deliveryInput is one action ready to go out: its texts are filled and its recipients are resolved.
type deliveryInput struct {
	FiringID uuid.UUID
	Step     int
	Action   Action
	Link     string
	People   []uuid.UUID
	// Organizations are reached by the e-mail of an email action only.
	Organizations []uuid.UUID
	// Fallback marks the e-mail that follows an in-app notification nobody read: it goes only to people who did not
	// read it, and it skips the checks the notification already passed.
	Fallback bool
	// Item is what a wait remembers about the event to check the rule's conditions again on late delivery.
	Item pendingItem
	// Late marks the delivery of a waiting in-app notification to a person who just opened the application: the
	// per-person throttle was claimed when it started waiting, added channels went out then, and it never waits again.
	Late bool
}

// target is how a person can be reached.
type target struct {
	accounts []uuid.UUID
	hasEmail bool
}

// channelDecision says whether an action on the channel reaches a person and, if not, why. A person without the
// required consent is never contacted; a person's own channel choice switches the action's channel off, and switching
// both off mutes the rule unless it is mandatory (then the rule's defaults stand).
func channelDecision(consentNeeded, granted bool, pref *Preference, mandatory bool, channel Channel) (bool, string) {
	if consentNeeded && !granted {
		return false, statusSkippedConsent
	}
	if pref != nil {
		effective := effectivePreference(*pref, mandatory)
		if !effective.wants(channel) {
			return false, statusSkippedMuted
		}
	}
	return true, statusSent
}

func effectivePreference(pref Preference, mandatory bool) Preference {
	if mandatory && pref.muted() {
		return Preference{InApp: true, Email: true}
	}
	return pref
}

// muted says whether the person switched every channel off.
func (p Preference) muted() bool { return !p.InApp && !p.Email && (p.Push == nil || !*p.Push) }

// wants says whether the choice leaves an action of the rule on the channel on. Without a choice about push the rule's
// push action stands, unless the person muted the rule.
func (p Preference) wants(channel Channel) bool {
	switch channel {
	case ChannelInApp:
		return p.InApp
	case ChannelEmail:
		return p.Email
	case ChannelPush:
		if p.Push == nil {
			return !p.muted()
		}
		return *p.Push
	}
	return true
}

// addedChannels lists the channels a person asked for that the rule's own actions do not use: somebody who switched
// e-mail on for a rule that only notifies in the app gets the same text by e-mail too.
func addedChannels(pref *Preference, mandatory bool, channel Channel, used map[Channel]bool) []Channel {
	if pref == nil {
		return nil
	}
	effective := effectivePreference(*pref, mandatory)
	var added []Channel
	if channel != ChannelInApp && effective.InApp && !used[ChannelInApp] {
		added = append(added, ChannelInApp)
	}
	if channel != ChannelEmail && effective.Email && !used[ChannelEmail] {
		added = append(added, ChannelEmail)
	}
	if channel != ChannelPush && effective.Push != nil && *effective.Push && !used[ChannelPush] {
		added = append(added, ChannelPush)
	}
	return added
}

// recipientRow is one line of the delivery log, written once the notification it points to exists.
type recipientRow struct {
	person  uuid.UUID
	channel Channel
	status  string
	inApp   bool
}

// deliver sends one action to its people: it checks conditions on the recipient, the category's consent, each
// person's own channel choice and the per-person throttle, creates one in-app notification for everybody reachable in
// the app and one queued mail per person, and writes a log line per person and channel. In-app notifications are
// written only for people with an enabled account; people without one can only receive e-mail.
func (d *Dispatcher) deliver(
	ctx context.Context,
	q *store,
	runtime *ruleRuntime,
	in deliveryInput,
	now time.Time,
) error {
	channel := in.Action.Channel
	switch channel {
	case ChannelSignage:
		return d.deliverSignage(ctx, q, runtime, in, now)
	case ChannelTablet:
		return d.deliverTablet(ctx, q, runtime, in, now)
	case ChannelInApp, ChannelEmail, ChannelPush:
	default:
		return nil
	}
	people := dedupePeople(in.People)
	organizations := dedupePeople(in.Organizations)
	if len(people) == 0 && (len(organizations) == 0 || channel != ChannelEmail) {
		return nil
	}
	targetRows, err := q.ListDeliveryTargets(ctx, uuidStrings(people))
	if err != nil {
		return fmt.Errorf("load recipients: %w", err)
	}
	targets := map[uuid.UUID]*target{}
	for _, row := range targetRows {
		found := targets[row.PersonID]
		if found == nil {
			found = &target{}
			targets[row.PersonID] = found
		}
		found.hasEmail = row.HasEmail
		if row.AccountID != nil {
			found.accounts = append(found.accounts, *row.AccountID)
		}
	}
	granted := map[uuid.UUID]bool{}
	if runtime.Consent {
		consented, err := q.ListGrantedConsentPeople(ctx, notifyrulesdb.ListGrantedConsentPeopleParams{
			CategoryID: *runtime.CategoryID, TextVersion: runtime.TextVersion, PersonIds: uuidStrings(people),
		})
		if err != nil {
			return fmt.Errorf("load consents: %w", err)
		}
		for _, person := range consented {
			granted[person] = true
		}
	}
	prefs, err := d.preferences(ctx, q, runtime, targets)
	if err != nil {
		return err
	}
	team, subscriptions, err := pushSubscriptions(ctx, q, channel, prefs, people)
	if err != nil {
		return err
	}
	mailEnabled, mailChecked := false, false
	mailOn := func() (bool, error) {
		if !mailChecked {
			var err error
			if mailEnabled, err = q.MailDeliveryEnabled(ctx); err != nil {
				return false, fmt.Errorf("read mail delivery switch: %w", err)
			}
			mailChecked = true
		}
		return mailEnabled, nil
	}

	// An online-only notification reaches only accounts that had the application open in a visible tab just now, on
	// one of the chosen devices if it names any. With a waiting time the others get it when they open it later.
	onlineOnly := channel == ChannelInApp && !in.Fallback && in.Action.InApp != nil && in.Action.InApp.OnlineOnly
	waits := onlineOnly && !in.Late && in.Action.InApp.LaterMinutes != nil && *in.Action.InApp.LaterMinutes > 0
	online, err := onlineAccounts(ctx, q, in.Action.InApp, onlineOnly, targets, now)
	if err != nil {
		return err
	}
	var waiting []uuid.UUID
	inAppAccounts := map[uuid.UUID][]uuid.UUID{}

	var rows []recipientRow
	var inAppPeople, mailPeople, pushPeople []uuid.UUID
	queueMail := func(person uuid.UUID, reach *target) error {
		if !reach.hasEmail {
			return nil
		}
		on, err := mailOn()
		if on {
			mailPeople = append(mailPeople, person)
		}
		return err
	}
	for _, person := range people {
		reach := targets[person]
		if reach == nil {
			continue
		}
		if !in.Fallback && runtime.Pass != nil && !runtime.Pass(person) {
			rows = append(rows, recipientRow{person: person, channel: channel, status: statusSkippedCondition})
			continue
		}
		pref := prefs[person]
		var channels []Channel
		ok, status := channelDecision(runtime.Consent, granted[person], pref, runtime.Mandatory, channel)
		if ok {
			channels = append(channels, channel)
		} else {
			rows = append(rows, recipientRow{person: person, channel: channel, status: status})
		}
		if status != statusSkippedConsent && !in.Fallback && !in.Late {
			added := addedChannels(pref, runtime.Mandatory, channel, runtime.Channels)
			channels = append(channels, runtime.claimAdded(person, channel, added)...)
		}
		if len(channels) == 0 {
			continue
		}
		if runtime.PersonThrottle != nil && !in.Fallback && !in.Late {
			claimed, err := q.ClaimThrottle(ctx, notifyrulesdb.ClaimThrottleParams{
				RuleID: runtime.ID, SubjectKey: "person:" + person.String(), Now: now,
				WindowStart: now.Add(-*runtime.PersonThrottle),
			})
			if err != nil {
				return fmt.Errorf("claim person throttle: %w", err)
			}
			if claimed == 0 {
				rows = append(rows, recipientRow{person: person, channel: channel, status: statusThrottled})
				continue
			}
		}
		for _, c := range channels {
			switch c {
			case ChannelInApp:
				accounts := reach.accounts
				if onlineOnly && len(accounts) > 0 {
					accounts = slices.DeleteFunc(slices.Clone(accounts), func(account uuid.UUID) bool { return !online[account] })
					if len(accounts) == 0 {
						if waits {
							waiting = append(waiting, person)
						} else {
							rows = append(rows, recipientRow{person: person, channel: ChannelInApp, status: statusSkippedOffline})
						}
						continue
					}
				}
				if len(accounts) > 0 {
					inAppPeople = append(inAppPeople, person)
					inAppAccounts[person] = accounts
				}
			case ChannelPush:
				if len(subscriptions[person]) > 0 {
					pushPeople = append(pushPeople, person)
					continue
				}
				if !mailsWithoutDevice(in.Action, runtime, pref, slices.Contains(team, person)) {
					rows = append(rows, recipientRow{person: person, channel: ChannelPush, status: statusSkippedNoDevice})
					continue
				}
				if err := queueMail(person, reach); err != nil {
					return err
				}
			case ChannelEmail:
				if err := queueMail(person, reach); err != nil {
					return err
				}
			}
		}
	}

	if runtime.Stats != nil {
		if runtime.Stats.Sent == nil {
			runtime.Stats.Sent = map[Channel]int{}
		}
		runtime.Stats.Sent[ChannelInApp] += len(inAppPeople)
		runtime.Stats.Sent[ChannelEmail] += len(mailPeople)
		runtime.Stats.Sent[ChannelPush] += len(pushPeople)
	}
	sentStatus := statusSent
	if in.Fallback {
		sentStatus = statusFallback
	}
	var notificationID *uuid.UUID
	if len(inAppPeople) > 0 {
		id := ids.New()
		var accounts []uuid.UUID
		for _, person := range inAppPeople {
			accounts = append(accounts, inAppAccounts[person]...)
		}
		params := notifyrulesdb.InsertRuleNotificationParams{
			ID: id, Title: in.Action.Title, Body: in.Action.Body, Link: optionalText(in.Link), CreatedAt: now,
			ExpiresAt: now.Add(notificationRetention), RuleID: &runtime.ID, FiringID: &in.FiringID,
			CategoryID: runtime.CategoryID,
		}
		appearanceParams(&params, in.Action.InApp, in.Link)
		if err = q.InsertRuleNotification(ctx, params); err != nil {
			return fmt.Errorf("insert rule notification: %w", err)
		}
		if err = q.InsertRuleNotificationRecipients(ctx, notifyrulesdb.InsertRuleNotificationRecipientsParams{
			NotificationID: id, AccountIds: uuidStrings(dedupePeople(accounts)),
		}); err != nil {
			return fmt.Errorf("insert rule notification recipients: %w", err)
		}
		notificationID = &id
		for _, person := range inAppPeople {
			rows = append(rows, recipientRow{person: person, channel: ChannelInApp, status: sentStatus, inApp: true})
		}
		if !in.Late {
			if err = d.scheduleFallback(ctx, q, in, inAppPeople, id, now); err != nil {
				return err
			}
		}
	}
	if err = d.startWaiting(ctx, q, in, waiting, now); err != nil {
		return err
	}
	for _, person := range pushPeople {
		for _, subscription := range subscriptions[person] {
			if err = q.InsertRulePush(ctx, notifyrulesdb.InsertRulePushParams{
				ID: ids.New(), SubscriptionID: subscription, FiringID: &in.FiringID,
				Title: Clip(in.Action.Title, MaxTitleLength), Body: Clip(in.Action.Body, MaxBodyLength),
				Link: optionalText(in.Link), Now: now,
			}); err != nil {
				return fmt.Errorf("queue push message: %w", err)
			}
		}
		rows = append(rows, recipientRow{person: person, channel: ChannelPush, status: sentStatus})
	}
	mail := d.newMailTexts(in.Action, in.Link, runtime.Name)
	signIn, err := d.passwordHolders(ctx, q, mail, mailPeople)
	if err != nil {
		return err
	}
	website, onWebsite, err := d.websiteMembers(ctx, q, mail, mailPeople)
	if err != nil {
		return err
	}
	for _, person := range mailPeople {
		person := person
		subject, body, link := mail.forRecipient(signIn[person])
		if !signIn[person] && onWebsite[person] {
			subject, body, link = mail.forWebsite(d, website, in.Action)
		}
		if err = q.InsertRuleMail(ctx, notifyrulesdb.InsertRuleMailParams{
			ID: ids.New(), PersonID: &person, Subject: subject, Body: body, Link: link, FiringID: &in.FiringID,
		}); err != nil {
			return fmt.Errorf("queue rule mail: %w", err)
		}
		rows = append(rows, recipientRow{person: person, channel: ChannelEmail, status: sentStatus})
	}
	if len(organizations) > 0 {
		on, err := mailOn()
		if err != nil {
			return err
		}
		// An organization is reached at its contact address and never signs in.
		subject, body, link := mail.forRecipient(false)
		for _, organization := range organizations {
			if !on {
				break
			}
			organization := organization
			if err = q.InsertRuleMail(ctx, notifyrulesdb.InsertRuleMailParams{
				ID: ids.New(), OrganizationID: &organization, Subject: subject, Body: body, Link: link,
				FiringID: &in.FiringID,
			}); err != nil {
				return fmt.Errorf("queue rule mail: %w", err)
			}
		}
	}
	for _, row := range rows {
		person := row.person
		var notification *uuid.UUID
		if row.inApp {
			notification = notificationID
		}
		if err = q.InsertFiringRecipient(ctx, notifyrulesdb.InsertFiringRecipientParams{
			ID: ids.New(), FiringID: in.FiringID, PersonID: &person, Channel: string(row.channel), Step: int32(in.Step),
			Status: row.status, NotificationID: notification, SentAt: now,
		}); err != nil {
			return fmt.Errorf("log recipient: %w", err)
		}
	}
	return nil
}

// mailsWithoutDevice says whether a person who turned push notifications on nowhere gets a push action's text by
// e-mail: when the action asks for it, or when a mandatory rule would otherwise not reach them at all. A rule with an
// e-mail action has its own e-mail, and so has somebody who added e-mail. Somebody who chose channels without e-mail gets one only in place of the push
// notifications they chose, never beside the app; people outside the team have no push to replace.
func mailsWithoutDevice(action Action, runtime *ruleRuntime, pref *Preference, team bool) bool {
	asked := action.Push != nil && action.Push.EmailWithoutDevice && !runtime.Channels[ChannelEmail]
	if pref == nil {
		return asked || (runtime.Mandatory && !runtime.Channels[ChannelInApp] && !runtime.Channels[ChannelEmail])
	}
	if pref.InApp || pref.Email {
		return false
	}
	return runtime.Mandatory || (asked && team)
}

// pushSubscriptions returns who of the people may sign in to the application and the browsers that show their push
// notifications, looked up only when the action or somebody's choice can use them.
func pushSubscriptions(
	ctx context.Context,
	q *store,
	channel Channel,
	prefs map[uuid.UUID]*Preference,
	people []uuid.UUID,
) ([]uuid.UUID, map[uuid.UUID][]uuid.UUID, error) {
	needed := channel == ChannelPush
	for _, pref := range prefs {
		needed = needed || (pref.Push != nil && *pref.Push)
	}
	if !needed || len(people) == 0 {
		return nil, nil, nil
	}
	team, err := q.ListPeopleWithPermission(ctx, notifyrulesdb.ListPeopleWithPermissionParams{
		PersonIds: uuidStrings(people), PermissionID: string(authorization.WebSignIn),
	})
	if err != nil {
		return nil, nil, fmt.Errorf("load people who may sign in: %w", err)
	}
	rows, err := q.ListPushSubscriptionsOfPeople(ctx, uuidStrings(team))
	if err != nil {
		return nil, nil, fmt.Errorf("load push subscriptions: %w", err)
	}
	found := map[uuid.UUID][]uuid.UUID{}
	for _, row := range rows {
		found[row.PersonID] = append(found[row.PersonID], row.ID)
	}
	return team, found, nil
}

// onlineAccounts returns the accounts that count as online for an online-only notification: a visible poll within
// the online window, on one of the chosen devices or device types if the notification names any.
func onlineAccounts(
	ctx context.Context,
	q *store,
	options *InAppOptions,
	onlineOnly bool,
	targets map[uuid.UUID]*target,
	now time.Time,
) (map[uuid.UUID]bool, error) {
	online := map[uuid.UUID]bool{}
	if !onlineOnly {
		return online, nil
	}
	var accounts []uuid.UUID
	for _, reach := range targets {
		accounts = append(accounts, reach.accounts...)
	}
	if len(accounts) == 0 {
		return online, nil
	}
	var found []uuid.UUID
	var err error
	if f := options.Devices; f != nil {
		found, err = q.ListOnlineAccountsAtDevices(ctx, notifyrulesdb.ListOnlineAccountsAtDevicesParams{
			AccountIds: uuidStrings(accounts), Since: now.Add(-onlineWindow),
			DeviceIds: uuidStrings(f.DeviceIDs), DeviceTypeIds: uuidStrings(f.DeviceTypeIDs),
		})
	} else {
		found, err = q.ListOnlineAccounts(ctx, notifyrulesdb.ListOnlineAccountsParams{
			AccountIds: uuidStrings(accounts), Since: now.Add(-onlineWindow),
		})
	}
	if err != nil {
		return nil, fmt.Errorf("load online accounts: %w", err)
	}
	for _, account := range found {
		online[account] = true
	}
	return online, nil
}

// startWaiting keeps an in-app notification for each person who is not online yet: the person's next visible poll
// (on a chosen device, if the action names any) delivers it while the firing is unresolved and the wait has not
// expired. The delivery log says "waiting" until then.
func (d *Dispatcher) startWaiting(ctx context.Context, q *store, in deliveryInput, people []uuid.UUID, now time.Time) error {
	if len(people) == 0 {
		return nil
	}
	action := in.Action
	actionJSON, err := json.Marshal(action)
	if err != nil {
		return fmt.Errorf("encode waiting action: %w", err)
	}
	item := in.Item
	item.Link, item.Fallback, item.NotificationID, item.Organizations = in.Link, false, nil, nil
	itemJSON, err := json.Marshal(item)
	if err != nil {
		return fmt.Errorf("encode waiting item: %w", err)
	}
	items := string(itemJSON)
	expires := now.Add(time.Duration(*action.InApp.LaterMinutes) * time.Minute)
	for _, person := range people {
		person := person
		logID, err := q.InsertFiringRecipientReturningID(ctx, notifyrulesdb.InsertFiringRecipientReturningIDParams{
			ID: ids.New(), FiringID: in.FiringID, PersonID: &person, Channel: string(ChannelInApp), Step: int32(in.Step),
			Status: statusWaiting, SentAt: now,
		})
		if err != nil {
			return fmt.Errorf("log waiting recipient: %w", err)
		}
		if err = q.InsertPresenceWait(ctx, notifyrulesdb.InsertPresenceWaitParams{
			ID: ids.New(), FiringID: in.FiringID, PersonID: person, Step: int32(in.Step), Action: string(actionJSON),
			Item: &items, LogID: &logID, ExpiresAt: expires, CreatedAt: now,
		}); err != nil {
			return fmt.Errorf("store waiting notification: %w", err)
		}
	}
	return nil
}

// appearanceParams copies how the action wants its in-app notification to look; without options it keeps the
// database defaults of a plain pop-up. A link button without a usable link falls back to no button.
func appearanceParams(params *notifyrulesdb.InsertRuleNotificationParams, options *InAppOptions, link string) {
	params.Appearance, params.Level, params.ButtonKind = string(AppearanceToast), string(LevelInfo), string(ButtonNone)
	if options == nil {
		return
	}
	params.Appearance, params.Level = string(options.Appearance), string(options.Level)
	if options.Appearance == AppearanceToast {
		seconds := int32(options.ToastSeconds) //nolint:gosec // validated to 0, 5, 10 or 30
		params.ToastSeconds = &seconds
	}
	params.OnlyButtonCloses, params.AllowLater = options.OnlyButtonCloses, options.AllowLater
	button := options.Button
	if button == nil || button.Kind == ButtonNone {
		return
	}
	params.ButtonKind = string(button.Kind)
	params.ButtonLabel = optionalText(Clip(strings.TrimSpace(button.Label), MaxButtonLabelLength))
	if button.Kind == ButtonLink {
		if link == "" {
			params.ButtonKind, params.ButtonLabel = string(ButtonNone), nil
			return
		}
		params.ButtonLink = &link
	}
}

// preferences loads the channel choices of the people's accounts for a central rule, by person. Personal rules have
// none: their owner changes or deletes the rule itself.
func (d *Dispatcher) preferences(
	ctx context.Context,
	q *store,
	runtime *ruleRuntime,
	targets map[uuid.UUID]*target,
) (map[uuid.UUID]*Preference, error) {
	prefs := map[uuid.UUID]*Preference{}
	if runtime.Personal {
		return prefs, nil
	}
	var accounts []uuid.UUID
	for _, reach := range targets {
		accounts = append(accounts, reach.accounts...)
	}
	if len(accounts) == 0 {
		return prefs, nil
	}
	rows, err := q.ListPreferencesOfRule(ctx, notifyrulesdb.ListPreferencesOfRuleParams{
		RuleID: runtime.ID, AccountIds: uuidStrings(accounts),
	})
	if err != nil {
		return nil, fmt.Errorf("load channel choices: %w", err)
	}
	byAccount := map[uuid.UUID]Preference{}
	for _, row := range rows {
		byAccount[row.AccountID] = Preference{InApp: row.InApp, Email: row.Email, Push: row.Push}
	}
	for person, reach := range targets {
		for _, account := range reach.accounts {
			if pref, ok := byAccount[account]; ok {
				prefs[person] = &pref
				break
			}
		}
	}
	return prefs, nil
}

// scheduleFallback queues the e-mail that follows an in-app notification when nobody read it in time.
func (d *Dispatcher) scheduleFallback(
	ctx context.Context,
	q *store,
	in deliveryInput,
	people []uuid.UUID,
	notificationID uuid.UUID,
	now time.Time,
) error {
	options := in.Action.InApp
	if in.Fallback || in.Action.Channel != ChannelInApp || options == nil || options.EmailFallbackMinutes == nil ||
		*options.EmailFallbackMinutes <= 0 {
		return nil
	}
	mail := in.Action
	mail.Channel, mail.InApp, mail.DelayMinutes = ChannelEmail, nil, 0
	due := now.Add(time.Duration(*options.EmailFallbackMinutes) * time.Minute)
	return d.schedule(ctx, q, in.FiringID, in.Step, due, mail, dedupePeople(people), pendingItem{
		Link: in.Link, Fallback: true, NotificationID: &notificationID,
	})
}

func optionalText(text string) *string {
	if text == "" {
		return nil
	}
	return &text
}

// mailPath is the link a mail may carry: only application paths, which the mail layout turns into addresses.
func mailPath(link string) string {
	if strings.HasPrefix(link, "/") {
		return link
	}
	return ""
}

// mailTexts are the texts of one action's e-mail in both variants: as written, for people who can sign in with a
// password, and without the print page, for everybody else.
type mailTexts struct {
	subject, body           string
	link                    *string
	plainSubject, plainBody string
	plainLink               *string
	// printPage says the texts or the link point to a print page, so the variants differ.
	printPage bool
}

func (d *Dispatcher) newMailTexts(action Action, link, ruleName string) mailTexts {
	texts := mailTexts{
		subject: Clip(action.Title, MaxTitleLength), body: Clip(action.Body, MaxBodyLength),
		link: optionalText(mailPath(link)),
	}
	pattern := d.printPagePattern()
	texts.printPage = (texts.link != nil && isPrintPageLink(*texts.link)) ||
		pattern.MatchString(action.Title) || pattern.MatchString(action.Body)
	if !texts.printPage {
		texts.plainSubject, texts.plainBody, texts.plainLink = texts.subject, texts.body, texts.link
		return texts
	}
	subject, body, plainLink := d.mailWithoutPrintPage(action.Title, action.Body, texts.link)
	if subject == "" {
		subject = singleLine(ruleName)
	}
	if body == "" {
		body = subject
	}
	texts.plainSubject, texts.plainBody = Clip(subject, MaxTitleLength), Clip(body, MaxBodyLength)
	texts.plainLink = plainLink
	return texts
}

// forRecipient returns the subject, body and link for a recipient who can, or cannot, sign in with a password.
func (m mailTexts) forRecipient(canSignIn bool) (string, string, *string) {
	if canSignIn {
		return m.subject, m.body, m.link
	}
	return m.plainSubject, m.plainBody, m.plainLink
}

// websiteMembers returns the address of the public website and which of the people can sign in there, looked up only when
// the mail points to a print page.
func (d *Dispatcher) websiteMembers(
	ctx context.Context,
	q *store,
	mail mailTexts,
	people []uuid.UUID,
) (string, map[uuid.UUID]bool, error) {
	if !mail.printPage || d.website == nil || len(people) == 0 {
		return "", nil, nil
	}
	address, err := d.website(ctx)
	if err != nil {
		return "", nil, fmt.Errorf("load website address: %w", err)
	}
	if address == "" {
		return "", nil, nil
	}
	found, err := q.ListPeopleWithLoginEmail(ctx, uuidStrings(people))
	if err != nil {
		return "", nil, fmt.Errorf("load login emails: %w", err)
	}
	members := map[uuid.UUID]bool{}
	for _, person := range found {
		members[person] = true
	}
	return address, members, nil
}

// passwordHolders lists which of the people can sign in with a password, looked up only when the mail points to a
// print page.
func (d *Dispatcher) passwordHolders(
	ctx context.Context,
	q *store,
	mail mailTexts,
	people []uuid.UUID,
) (map[uuid.UUID]bool, error) {
	holders := map[uuid.UUID]bool{}
	if !mail.printPage {
		for _, person := range people {
			holders[person] = true
		}
		return holders, nil
	}
	if len(people) == 0 {
		return holders, nil
	}
	found, err := q.ListPeopleWithPasswordAccount(ctx, uuidStrings(people))
	if err != nil {
		return nil, fmt.Errorf("load password sign-ins: %w", err)
	}
	for _, person := range found {
		holders[person] = true
	}
	return holders, nil
}
