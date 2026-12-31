# Public website

The public website is a separate application in its own repository. Core owns its content and serves it through a documented public API, so the website can be replaced without changing Core. Staff write posts in the app under Communication › Articles (called articles there) and notices under Announcements. Everything else comes from where it already is in the app: material from the inventory, machine status from the machines, events and open days from their areas. What describes the makerspace itself (texts, pictures and 3D models of the devices, the texts of the material page, their order) belongs to the website's own repository.

## Content

Texts are German with an optional English version. Without one the API returns `en: null` and the website shows the German text. Post bodies are Markdown; the website must not render raw HTML from them.

| Content  | Meaning                                                                                                                                                                                                                |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Post     | A contribution with its own page. `publishedAt` null is a draft, a future moment a planned post that appears by itself.                                                                                                |
| Notice   | Not a post: the one banner on top of the news. Written on the page [Announcements](announcements.md) or taken from an event or a break; the public API returns the most urgent one.                                    |
| Device   | A device page of the website. The website tells the app which devices it has (see [Places](#places)); a machine is linked to one of them on its page in the app, under Website. Several machines can share one device. |
| Material | A material type is shown in one group of the material page, chosen in the dialog of the type under Inventory › Categories, or not at all. Every active article of a shown type is on the website.                      |
| Image    | A picture of the media library ([Media](media.md)), with description, credit and licence. These belong to the picture, so they are the same wherever it is used.                                                       |
| Colour   | Fills the banner of a post without a banner image. Its default image, when it has one, stands in for a missing picture of a post.                                                                                      |

A post has a picture for its page (banner) and one for the overview (cover). In the editor the overview shows the same as the page unless the post gets a preview picture of its own there, or the pattern while the page has a picture. Whichever of the two has no picture gets a pattern in the colour of the post on the website. `pattern` names the one chosen for the post: a machine that stands out among the others, or a general one (`WebsitePostPattern` in the contract). When it is null, or a name the website does not know, the website picks one by the title.

A new post without a chosen colour gets a random one that differs from the newest entry's. At least one colour always exists. Pictures are chosen from Media, where new ones can be uploaded on the way; one that is replaced, or whose post is deleted, stays there. Colours are changed through the API. A colour in use cannot be deleted (409 `website_in_use` lists where), nor can a picture (409 `media_in_use`).

### Places

`PUT /website/places` replaces the lists of devices and material groups of the website, each with its slug and its name in German and English. Only the server of the website can call it, with its key; it does so when it starts. Until then the app offers no choice of device or group. A place the website no longer tells is not offered and not shown, but what was linked to it stays linked, so it is back when the website brings it back.

### Names of material

The inventory is kept in English, so the app asks only for German names: of a type and its variants in the dialog of the type, and of a colour in the dialog of an article. The name of a colour counts for all articles in this colour, whatever its capitals. An article without a colour has a name of its own. A name that is missing in German or English is the inventory's.

## Permissions

| Permission                  | Allows                                                                                                                                                                                                                                                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `website.read`              | See the page Articles, drafts included, and what the website shows of the inventory and the machines                                                                                                                                                                                                                                              |
| `website.manage`            | Create, edit and delete drafts, and manage [Media](media.md#permissions)                                                                                                                                                                                                                                                                          |
| `website.publish`           | Together with `website.manage`: change anything that is or becomes public. A planned post counts as public. Colours, the choice of a machine's device, and the place and names of material always do. Making a variant a type of its own in the inventory takes its place and name along without this permission; so does the order of the types. |
| `website.connection.manage` | Settings › Website: set the address of the website and make or withdraw the key of its server                                                                                                                                                                                                                                                     |

## Public API

`/public/website/*` needs no session and is limited per client address.

| Operation                                       | Returns                                                                                              |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /public/website/news`                      | The current notice and the published posts, newest first (`limit`, `offset`, `total`)                |
| `GET /public/website/posts/{slug}`              | One published post                                                                                   |
| `GET /public/website/material`                  | The groups with what is in them and whether it runs low; articles that look the same are one entry   |
| `GET /public/website/machines`                  | Status, expected return and, for connected printers, state and progress of machines (see below)      |
| `GET /public/website/calendar`                  | Breaks, public holidays, public events of up to 400 days and all competencies to show                |
| `GET /public/website/events`                    | The published events, upcoming or past (`scope`, `limit`, `offset`, `hasMore`)                       |
| `GET /public/website/images/{imageId}/{sha256}` | The bytes of an image that something public uses; the address changes with the content, so it caches |

Open days come from the existing `GET /public/open-days`, one event with its programme, files and places from `GET /public/events/{publicId}`.

The API is stable for the website: fields are added, not renamed or removed. It never returns quantities, prices, manufacturers, storage places, jobs or names of people. Machines whose running job was hidden from signage are left out. Everything not public answers 404, like something that does not exist.

**Machine status.** A machine is listed only when a device of the website is chosen for it; `device` is the slug of that device. `status` comes from the machine's one status ([working-groups.md](working-groups.md#status-of-machines-and-places)) and its runs, the first that applies:

1. `out_of_order` or `maintenance`, the machine's status. `availableFrom` is its "back around" date, null without one or once the day has passed.
2. `in_use` while a run is running, recorded or entered by hand (until its planned end), or while the printer itself reports a print. A recorded run whose estimated end passed more than 12 hours ago no longer counts while the connector is offline or disconnected from the printer, because nothing would report its end. The run itself stays open in the logbook.
3. `available`.

`limited` is true while the machine has the status `limited`: it can be used, so `status` is `available` or `in_use`.

`state`, `progressPercent` and `remainingMinutes` come from the printer connector; without one `state` is `unknown`, while `status` is still right. The note of a status is never returned.

The website decides itself which devices its home page lists.

`available` says whether there is any, `low` whether what is left is at or below the low-stock threshold of the article in the inventory. Several articles in one entry run low only when all that are there do. The number and the threshold stay in Core.

An article is shown under the name of its colour, or its own when it has none. Names the inventory builds itself contain the manufacturer; then the material type is shown. Material types and variants have names for the website too (`typeName`, `variantName`), else those of the inventory (`type`, `variant`). A manufacturer that staff typed into a colour or a website name is not recognised.

## Events

Events are planned in the app under Events ([events.md](events.md)). The website gets every event whose public page is on, so an event that must not be listed must not be published. Nothing names helpers or attendees.

- **List.** `scope=upcoming` returns what has not ended, cancelled events included (`status`), earliest first; `scope=past` completed events and confirmed ones that have ended, latest first. The time is that of the public programme, or of the public shifts when there is no public programme. `description` is the full text; the website shortens it for cards.
- **Colour.** `color` is always set: the chosen colour, else the one the app derives.
- **Registration.** `registration` is null when nobody has to register. Its `state` is about people without an account: `open`, `full`, `members_only` or `closed`; `freePlaces` adds up the registrations that are open.
- **Banners.** An event has a banner for the overview (`hasBanner` and `drawing` in the list) and one for its own page (the same fields in `/public/events/{publicId}`). With `hasBanner` the image is at `/public/events/{publicId}/banner`, with `?place=overview` for the overview. Without one `drawing` names the drawing to show (`EventDrawing` in the contract); when that is null, or a name the website does not know, the website chooses. `bannerTextColor` of the page is set when the image is meant to fill the whole head of the page: the text on it then has this colour, and with `bannerBackgroundColor` it stands in a box of that colour. When it is null, or missing in an older version, the image stands beside the text. The page's fields already contain the choice for the overview when none was made for the page.
- **English.** Titles, descriptions and places of events and programme items have an optional English version. Shifts, positions and file descriptions have none.
- **Signing up.** The server of the website calls `POST /public/events/{publicId}/email-codes`, `…/signups` and `…/attendance/{eventAttendanceId}/registrations` with `X-Website-Key`. All its visitors then share a limit of 500 signups and codes within 15 minutes instead of the 20 of one address, so the website has to limit requests per client itself. `managementUrl` leads to `<address>/events/signup/manage#token=<token>` for helpers and `<address>/events/registration/manage#token=<token>` for registrations; the website has to serve both pages. The confirmation Core mails after a signup contains the same link. The website passes the language of its page as `?language=de` or `en` to these three operations: the e-mails are then in that language, and the link gets `?lang=de` or `en` before the `#`, so the page opens in it. `confirmationSent` in the answer says whether the confirmation was mailed; if not, the page has to show the link as the only copy. Their server passes the token as `X-Event-Signup-Token`, together with the key, to `/public/event-signups/current` (read, change, `/cancel`) and `/public/event-registrations/current/cancel`. Without the key these calls work only from the app's own pages, and the links lead to the app.
- **Signing up with an account.** The code that confirms the address also signs in the account with this login email. After the visitor entered it, the server of the website first calls `POST /website-account/events/{publicId}/sessions` with the address and the code. 201 returns a session like `/website-account/sessions`; the place is then taken with it (`/website-account/events/{publicId}/…`), under the name of the account and without a private link. 204 means the code is right but no account can sign in with the address; the code stays valid for the signup without an account. A wrong code answers 422 either way, so nothing tells whether an address has an account before the code is right. Signups made earlier for the same event with the address, but without an account, then belong to the account, except helper places changed since, whose address may not be confirmed; their private links keep working. Wrong codes count against the budget of the account for emailed codes (ten within 24 hours, all kinds together); after that the code no longer signs in, only signing up without an account works.

## Visitor accounts

Visitors sign in on the website with their account of the app and see their jobs, prints with timelapse, costs and notification settings. Costs are shown only; paying happens in the makerspace.

**Connection.** Under Settings › Website an administrator enters the address of the website and makes a key. The server of the website sends the key as `X-Website-Key`; the app stores only its digest and shows it once. Without address and key nobody can sign in on the website. A new or withdrawn key, or another address, signs every visitor out. Changes need a sign-in within ten minutes.

**What keeps a copy of the website out.** Sign-in links lead to the entered address and nowhere else, so a copy at another address never gets one. The account operations need the key, so a copy cannot use a session either. The key belongs only on the server of the website, never in the page.

**What does not.** A link can be opened on another device and then signs in the browser that asked for it. A copy of the website can therefore ask the real one for a link in the background; whoever confirms the mail that arrives signs the copy in, to their own visitor data and nothing else. This was accepted so that people who read their mail on the phone can sign in on a computer. The mail and the page say which browser asked, and nothing is confirmed without a press.

**Sign-in.**

1. The visitor enters an email address; the server of the website calls `POST /website-account/sign-in-links` with the name of the browser (`device`) and the `language` of the page (`de` or `en`, default `en`), in which the mail is written. The answer never tells whether the address has an account, and the page must not suggest it does. The app mails at most five links per address and 500 in all within 15 minutes and sees only the server, so the website has to limit requests per client itself.
2. The answer carries a `requestToken`. The website keeps it for this browser only, in an `HttpOnly` cookie, and tries `POST /website-account/sessions` with it every few seconds; 401 means not confirmed yet, or no account.
3. The mail links to `<address>/account/sign-in#token=<token>`. The token is in the fragment, so it reaches no server log. The page hands it to its own server, which calls `POST /website-account/sign-in-links/lookup`, with the `requestToken` of the browser if it has one.
4. With `sameBrowser` the visitor opened the link where they asked: the server signs them in at once with `POST /website-account/sessions` and the token. Otherwise the page shows the device and the time, and only after a press calls `POST /website-account/sign-in-links/approve`. Never confirm without the press: mail scanners open links too, and somebody else may have asked for the link.
5. The server keeps the session token to itself. The browser gets a cookie of the website (`HttpOnly`, `Secure`, `SameSite=Lax`) that stands for it.
6. Further calls carry `X-Website-Key` and `Authorization: Bearer <session token>`. A 401 means the session ended: drop the cookie and ask for the email address again.

| Operation                                                                           | Returns                                                                    |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `GET /website-account/profile`                                                      | Name, login email, member since, number of jobs, machine time, open amount |
| `GET /website-account/jobs`, `GET /website-account/jobs/{jobId}`                    | The visitor's jobs; one with material, prints and the order it is on       |
| `GET /website-account/costs`                                                        | Jobs not on an order yet, open and finished orders                         |
| `GET /print-pages/{runId}` and its timelapse, file and preview content              | A recorded print                                                           |
| `GET /website-account/event-signups`, `POST …/{signupId}/cancel`                    | What the visitor signed up for at events, upcoming and past; cancels one   |
| `POST /website-account/events/{publicId}/signups`, `…/registrations`                | Signs the visitor up as a helper or registers them, without a code         |
| `GET /me/notifications/settings` and the `PUT` operations for consents and channels | The visitor's notification settings                                        |
| `POST /auth/logout`                                                                 | Ends the session                                                           |

Everything is limited to jobs and orders whose recipient is the visitor as a person; jobs for an organization are left out. Anything else answers 404. Mails link prints to `<address>/account/prints/{runId}` for people who cannot sign in to the app with a password. Mails about a training lead them to `<address>/konto`. The website has to serve these pages.

**Events.** A visitor signs up with the name of their account, so without a code. A website session has no permissions, whatever the account's roles are: it takes only what people without an account can take on the public page, everything else is 409 `signup_unavailable`. Members register for the rest in the app. The app shows these signups like those of any member. Signups made with an emailed code belong to no account: they are not listed and are managed with their link.

## Data

Tables `website_*` (migrations 00170, 00171 and 00188); sign-in links are in `auth_challenges` (00171, 00195). They name nobody; who changed what is in the audit log, with field names only. Images are in the [media library](media.md#data).
