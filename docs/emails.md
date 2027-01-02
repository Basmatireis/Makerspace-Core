# E-mails

Everything Core mails to people shares one design: the logo and name, a colour field with a large headline, the text, facts in rows, one button and a dark footer with the legal links. Mails to HTU (invoices, project requests and advances) stay plain letters (`RenderBranded`).

## Who writes what

| Mail                                                                                              | Written by                                                                                   | Language                         |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------- |
| Sign-in to the app, invitation, new password, password changed, address to confirm, account ready | `notifications/account_mails.go`                                                             | English                          |
| Codes for the check-in and the registration at the tablet, survey                                 | `notifications/account_mails.go`                                                             | German with a short English part |
| Sign-in on the website                                                                            | `notifications/account_mails.go`                                                             | that of the website's page       |
| Code and confirmation for an event signup without an account                                      | `events/mails.go`                                                                            | that of the page                 |
| Everything a notification rule sends                                                              | the rule (title, text) and the event behind it (facts, colour, drawing, label of the button) | that of the rule's text          |

`notifications.Mail` holds the parts of a mail; `RenderMail` writes the HTML and the plain text from it, so both say the same. Every value is escaped, and only `http(s)` addresses become links.

- **Colours.** They come from the branding: the primary colour for ordinary mails, the secondary one for good news, a light accent for problems and changes, a light primary for the team. Mails about an event take the colour and the drawing of the event. Text on a colour is dark or white, whichever is easier to read.
- **Pictures.** Logo and drawing are attached to the mail and shown from there, nothing is loaded from the internet. A drawing never carries information. SVG logos are left out, because most mail programs do not show them.
- **Font.** The headline font is embedded. Apple Mail shows it, Gmail and Outlook fall back to Arial.

## Mails of notification rules

The title of the rule's e-mail action becomes the headline and the subject; the event adds what the mail is about, for example `Dein Druck ist fertig: Lampenschirm` or `You’re on duty: Thu 14 Jan, 16:00–18:00`. The text stands above the facts. A trigger without facts of its own gets a plain mail with the text and a button.

- **German with an English part.** A paragraph of the text that starts with `English:` moves to a small section at the end. A text with such a paragraph counts as German, so the facts, the button and the footer are German too.
- **Open days.** The facts are loaded for each recipient when the mail is queued: their own time, who else is there, free places, their next duty and how they stand in the semester, counted with the [staffing rules](staffing-and-dashboard.md). The mail about a freed place does not say who left it.
- **Links.** A person who may not open the staff page of a print or training gets a button to their own page: in the app if they sign in there with a password, else on the website.
- **Privacy requests.** The reminder never says who asked, neither in the mail nor in the notification.

The facts are written into `notification_mail_outbox.details` and deleted with the row when the mail is sent, at the latest after a day.

## Recommended texts

Core ships no rules (see [notifications.md](notifications.md#system-notifications)). These texts fit the design; titles are short because they become the headline.

| Trigger                                                     | Title                         | Text                                                                                                                                                                     |
| ----------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `run_finished`, successful                                  | Dein Druck ist fertig         | `Du siehst ihn in deinem Konto.` / `English: Your print “{job}” is ready. You can see it in your account.`                                                               |
| `run_finished`, not successful                              | Dein Druck hat nicht geklappt | `Dein Druck wurde nicht wie geplant fertig. Frag am besten im Makerspace nach.` / `English: Your print “{job}” did not finish as planned. Please ask at the makerspace.` |
| `timelapse_ready`                                           | Schau deinem Druck zu         | `Der Zeitraffer von {title} ist da.` / `English: The timelapse of your print “{title}” is ready.`                                                                        |
| `training_recorded`                                         | Einschulung eingetragen       | `Wir haben deine Einschulung {training} eingetragen.` / `English: Your training “{training}” was recorded.`                                                              |
| `lab_rules_published`                                       | Neue Laborordnung             | `Version {version} gilt ab jetzt. Bitte lies und bestätige sie.` / `English: New Lab Rules (version {version}) are now in effect. Please read and confirm them.`         |
| 24 hours before each open day, recipient `day_team`         | You’re on duty tomorrow       | `A reminder of your duty: you look after the visitors at this open day.`                                                                                                 |
| 72 hours before each open day, condition no supervisors yet | Supervisor needed             | `This open day is in three days and nobody has signed up as supervisor. Can you take a timeslot?`                                                                        |
| `period_opens`                                              | Sign up for duty              | `The open days of {period} are planned. Choose the timeslots you want to take before the sign-up closes.`                                                                |
| `place_freed`                                               | Supervisor place free         | `Somebody can’t make it, so a supervisor place is free again. Can you step in?`                                                                                          |
| `open_day_assigned_by_other`                                | You’re on duty                | `{by} signed you up for this open day.`                                                                                                                                  |
| `open_day_unassigned_by_other`                              | You’re off duty               | `{by} took you off this open day. You don’t need to come.`                                                                                                               |
| `open_day_timeslot_changed`                                 | New time for your duty        | `{by} moved your timeslot. You are still signed up.`                                                                                                                     |
| `open_day_timeslot_removed`                                 | Your timeslot was removed     | `{by} removed this timeslot from the plan. You are no longer on duty then, but the open day itself takes place.`                                                         |
| `open_day_cancelled`                                        | Your duty is cancelled        | `{by} cancelled this open day. The makerspace has no open day then and you don’t need to come.`                                                                          |
| `cash_count_difference`                                     | {difference} {direction}      | `{counter} counted the cash register and found a difference.`                                                                                                            |
| `privacy_request_due`                                       | Data request still open       | `A visitor asked for {type} of their data. The request is still open and the legal deadline is near.`                                                                    |

`/` separates paragraphs, which are written with an empty line between them.
