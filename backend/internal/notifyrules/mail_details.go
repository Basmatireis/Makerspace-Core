package notifyrules

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/notifications"
	notifyrulesdb "github.com/Basmatireis/Makerspace-Core/backend/internal/notifyrules/db"
	"github.com/google/uuid"
)

// MailDetails is what an event adds to the e-mail of its notifications. The rule writes title and text; the event knows
// the facts, the colour and what the button is for.
type MailDetails struct {
	// Note follows the title in the subject and says what the mail is about, such as the name of a print.
	Note   string             `json:"note,omitempty"`
	Design notifications.Mail `json:"design"`
	// German replaces Design when the rule's text is German, which one with an "English:" paragraph is.
	German *notifications.Mail `json:"german,omitempty"`
	// OwnPage is where people see their own thing who may not open the page the event links to.
	OwnPage *OwnPage `json:"ownPage,omitempty"`
	// OpenDay is filled with facts for each recipient when the mail is queued.
	OpenDay *OpenDayMail `json:"openDay,omitempty"`
}

// OwnPage replaces StaffLink in mails to people who lack the Permission it needs.
type OwnPage struct {
	StaffLink  string                   `json:"staffLink"`
	Permission authorization.Permission `json:"permission"`
	// AppPath is for people who sign in to the app, WebsitePath for those who sign in on the website.
	AppPath     string `json:"appPath"`
	WebsitePath string `json:"websitePath,omitempty"`
}

// queuedMail is one row of the mail outbox.
type queuedMail struct {
	subject, body string
	link, details *string
}

// mailComposer writes the mails of one action for its recipients.
type mailComposer struct {
	dispatcher     *Dispatcher
	action         Action
	details        *MailDetails
	common, own    mailTexts
	staff          map[uuid.UUID]bool
	passwords      map[uuid.UUID]bool
	website        string
	websiteMembers map[uuid.UUID]bool
	openDays       map[uuid.UUID]openDayFacts
}

func (d *Dispatcher) newMailComposer(
	ctx context.Context,
	q *store,
	in deliveryInput,
	ruleName string,
	people []uuid.UUID,
) (*mailComposer, error) {
	c := &mailComposer{
		dispatcher: d, action: in.Action, details: in.Item.Mail, common: d.newMailTexts(in.Action, in.Link, ruleName),
		staff: map[uuid.UUID]bool{},
	}
	c.own = c.common
	needsSignIn := c.common.printPage
	if page := c.ownPage(); page != nil && in.Link == page.StaffLink {
		c.own = d.newMailTexts(in.Action, page.AppPath, ruleName)
		c.own.printPage, c.own.plainLink = true, nil
		needsSignIn = true
		if len(people) > 0 {
			allowed, err := q.ListPeopleWithPermission(ctx, notifyrulesdb.ListPeopleWithPermissionParams{
				PersonIds: uuidStrings(people), PermissionID: string(page.Permission),
			})
			if err != nil {
				return nil, fmt.Errorf("load who may open the page: %w", err)
			}
			for _, person := range allowed {
				c.staff[person] = true
			}
		}
	}
	var err error
	if c.passwords, err = d.passwordHolders(ctx, q, needsSignIn, people); err != nil {
		return nil, err
	}
	if c.website, c.websiteMembers, err = d.websiteMembers(ctx, q, needsSignIn, people); err != nil {
		return nil, err
	}
	if c.details != nil && c.details.OpenDay != nil {
		if c.openDays, err = d.openDayFacts(ctx, q, *c.details.OpenDay, people); err != nil {
			return nil, err
		}
	}
	return c, nil
}

func (c *mailComposer) ownPage() *OwnPage {
	if c.details == nil {
		return nil
	}
	return c.details.OwnPage
}

// forPerson is the mail to one person; nil stands for an organization, which never signs in.
func (c *mailComposer) forPerson(person *uuid.UUID) (queuedMail, error) {
	texts, facts := c.own, openDayFacts{}
	password, member := false, false
	if person != nil {
		if c.staff[*person] {
			texts = c.common
		}
		password, member, facts = c.passwords[*person], c.websiteMembers[*person], c.openDays[*person]
	}
	subject, body, link := texts.forRecipient(password)
	address := ""
	if !password && member {
		subject, body, address = c.forWebsite(texts)
	}
	mail := queuedMail{subject: subject, body: body, link: link}
	if c.details == nil && address == "" {
		return mail, nil
	}
	design, note := notifications.Mail{Tone: notifications.ToneTeam, Compact: true}, ""
	if c.details != nil {
		design, note = c.details.Design, c.details.Note
		if _, english := notifications.SplitEnglish(body); english != "" && c.details.German != nil {
			design = *c.details.German
		}
	}
	action := notifications.Action{}
	if design.Action != nil {
		action = *design.Action
	}
	if c.details != nil && c.details.OpenDay != nil {
		design.Tone, design.Compact = facts.tone, true
		design.Facts, design.Footnote = facts.facts, facts.footnote
		action, note = facts.action, facts.note
	}
	if address != "" {
		action.URL = address
	}
	if action != (notifications.Action{}) {
		design.Action = &action
	}
	if design.Headline == "" {
		design.Headline = subject
	}
	if note = singleLine(note); note != "" && !strings.Contains(subject, note) {
		mail.subject = Clip(subject+": "+note, MaxTitleLength)
	}
	encoded, err := json.Marshal(design)
	if err != nil {
		return queuedMail{}, fmt.Errorf("encode mail details: %w", err)
	}
	details := string(encoded)
	mail.details = &details
	return mail, nil
}

// forWebsite is the mail for somebody who signs in on the public website instead of the app: addresses of print pages
// lead there, and so does the button, whose address is returned.
func (c *mailComposer) forWebsite(texts mailTexts) (subject, body, address string) {
	d := c.dispatcher
	prefix := c.website + d.websitePrintPath
	body = d.printPagePattern().ReplaceAllStringFunc(texts.body, func(address string) string {
		return prefix + strings.TrimPrefix(address, d.publicBaseURL+PrintPageLinkPrefix)
	})
	if len([]rune(body)) > MaxBodyLength {
		// Cutting the text could cut an address.
		body = texts.plainBody
	}
	page := c.ownPage()
	switch {
	case texts.link != nil && isPrintPageLink(*texts.link):
		address = prefix + strings.TrimPrefix(*texts.link, PrintPageLinkPrefix)
	case texts.link != nil && page != nil && *texts.link == page.AppPath && page.WebsitePath != "":
		address = c.website + page.WebsitePath
	}
	return texts.plainSubject, body, address
}

// peopleSet is the people as a set.
func peopleSet(people []uuid.UUID) map[uuid.UUID]bool {
	set := make(map[uuid.UUID]bool, len(people))
	for _, person := range people {
		set[person] = true
	}
	return set
}
