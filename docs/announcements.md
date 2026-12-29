# Announcements

Everything the makerspace tells people is written once, on the page **Announcements** (`/announcements`), and shows on the places chosen there: the website, the screens, the entrance tablets (kiosk) and the app. Breaks and public events come by themselves. The feature lives in `backend/internal/announcements` (HTTP tag _Announcements_, migration 00186) and `frontend/src/features/announcements`.

It replaces Directory › Messages, Signage › Announcements and Website › Notices. Their old addresses lead to the new page.

## What an announcement is

| Part    | Rules                                                                                                                                                                      |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text    | Title (German required) and an optional text, each with an optional English version.                                                                                       |
| Time    | From (empty: now) and Until (empty: until it is stopped). One for the app alone ends after 90 days at the latest.                                                          |
| Look    | Tone: info, warning, critical or neutral. An own colour and a background image count for the website and the screens; white or dark text has to be readable on the colour. |
| Link    | An `https://` address. For the website alone also a `mailto:` address or a path of the website, for the app alone also a path of the app.                                  |
| Website | On or off.                                                                                                                                                                 |
| Screens | Banner on top, card or full screen; on all screens or on chosen ones.                                                                                                      |
| Kiosk   | On the start screen, or after every check-in (optionally until the person taps it away).                                                                                   |
| App     | Bell only, pop-up, banner or dialog (the last two optionally with "Remind me later"), to the people who hold one of the chosen roles.                                      |

## What shows where

- **Website.** One banner, never two: critical, then warning, then any other announcement, then an event, then a break. Among equals the one that started last wins. The website reads it as `notice` of `GET /public/website/news`.
- **Screens.** Every announcement in force, urgent ones first. A banner or card stands in the announcement widget of the scene if there is one that shows it, else it lies over the scene, so no scene needs a widget. Full screen always covers the scene; several take turns every 12 seconds. German and English take turns every 30 seconds. See [signage-player.md](signage-player.md).
- **Kiosk.** Every announcement in force, together with the notices of notification rules, in `GET /terminal/context`. German and English stand below each other.
- **App.** Sent once, when the announcement starts, by the job `announcements.app` (every minute) or at once. Editing changes every copy; a role added later receives it, a removed one loses it, and nobody who dismissed it gets it again; stopping or deleting retracts it. An account may send at most 10 an hour, planned ones included (429). Consents and channels of notification rules do not apply. "Read by X of Y" leaves out people who dismissed it.

The page itself shows the English version, like the rest of the app, and the German one where there is no English one. Its search finds both.

## Breaks and events

Breaks of the open days and events with a public page are announced from a week before they start until they end. Nothing is stored for them: the page and every place read them from [Open days](open-days.md) and Events. A break is announced without its name and with the next open day. One switch per place decides where they show (table `announcement_sources`); at first only the website.

## Permissions

| Place             | Needs                                  |
| ----------------- | -------------------------------------- |
| Website           | `website.manage` and `website.publish` |
| Screens and kiosk | `signage.override`                     |
| App               | `notifications.send`                   |

An announcement can be changed, stopped or deleted only by somebody who may use all of its places, and the form offers only the places the user may use. Who may read a place's area (`website.read`, `signage.read`) sees its announcements without changing them. The background image comes from [Media](media.md); `signage.override` is enough to choose and upload one.

## Privacy and retention

An announcement names no author; the audit log records who changed it (`announcement.*`, `announcement_source.*`), with the names of the changed fields and never the text. Announcements, drafts taken over from the website's notices included, are deleted 30 days after they ended (category `signage.announcements`), by the scheduler and without a policy. Copies in the bell follow the 90 days of [notifications](notifications.md).

## What stays from before

Signage announcement templates and announcements started from them stay in the database and the API (see [signage.md](signage.md)), but no page offers them any more. One that still runs is listed and can be stopped. Rules and widgets that wait for a certain template keep that setting; an announcement without a template fits all of them.
