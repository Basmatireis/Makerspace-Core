# Events

Events are the workshops, fairs and community days of the lab. Organizers plan them in the app; members see confirmed events and take helper places themselves; visitors see a public page and can sign up without an account.

## Domain

| Object                    | What it is                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Event                     | Internal name, description, location and owner (a person); public title, description and location; status; public page and public-signup switches; files and one public banner.                                                                                                                                                                                                       |
| Session                   | A programme slot visitors attend: time, optional name and location, public or internal, scheduled or cancelled.                                                                                                                                                                                                                                                                       |
| Shift                     | A helper time slot, optionally linked to a session, with its own public flag, optional signup window and status `draft`, `open`, `closed` or `cancelled` (shown as Draft, Signup open, Signup closed, Cancelled).                                                                                                                                                                     |
| Position (requirement)    | What a shift needs, for example "Bar 2×": a name, the number of places and who may fill it: any member or members with one of some roles, plus trainings they must hold; optionally people without an account (`publicSignup` `verified` or `anonymous`). Each position says whether it is listed on the public page (`isPublic`, default off). Positions are saved with their shift. |
| Assignment                | One helper in one place: a linked person, a name with an e-mail address, or an anonymous count (no phone numbers are taken), its source (`public_signup`, `authenticated_self` shown as Member, `authenticated_on_behalf`, `staff_entry`), active or cancelled, and a marker when an overlap was overridden.                                                                          |
| Registration (attendance) | Attendee registration for the whole event, one programme item or one shift, separate from the helpers: optional capacity and the same signup rules as a position (roles, trainings, verified e-mail, anonymous). At most one per target.                                                                                                                                              |
| Attendee                  | One registration: a linked person, a name with a confirmed e-mail address, or an anonymous count; active or cancelled.                                                                                                                                                                                                                                                                |
| Task list, task           | Planning checklist: a task is open or done, may be Important, has an optional assignee and due time.                                                                                                                                                                                                                                                                                  |

## Lifecycle

```
draft ⇄ confirmed → completed
  └──────┴──────→ cancelled
```

- **Confirm** needs an owner and at least one scheduled session or shift that is not cancelled. Confirming a draft event opens its draft shifts for signup (closed and cancelled shifts stay as they are); going back to draft leaves the shifts as they are. Completing or cancelling an event closes signup on its open shifts. Confirmed events can go back to draft.
- **Completed and cancelled** are final and set `closedAt`. Details, sessions, shifts, positions and assignments become read-only; tasks and files stay editable. Personal data of signups is erased by the admin cleanup command once the event has been closed for longer than `EVENT_SIGNUP_RETENTION`.
- **Delete** works only for a draft that never had an assignment (also a cancelled one).
- **Public page.** Publishing needs a draft or confirmed event with an owner, a public title and a public scheduled session or public shift. A completed or cancelled event stays public until someone unpublishes it; it cannot be published again. The public link can be rotated while the event is open. A published event is also listed on the website with its current link ([website.md](website.md#events)); English versions of the public texts and of the programme items' name, location and description are for the website only and need the German text.
- **Signup** — public and in the app — opens only for **confirmed** events. A position takes signups when the shift is open, its session is not cancelled, the shift has not ended and the optional signup window is open; public signup additionally needs the public page, the public-signup switch and a public shift. On the public page a place shows `not_open` before signup starts (or while it is switched off) and `closed` once its shift has ended or stopped taking signups.

`GET /events/{id}` returns the derived `goLive` readiness so clients do not repeat these rules: the public page (`off`/`live`) and what publishing still needs, public helper signup (`off`, `open`, `opens_at` with `opensAt`, `closed`) and what it still needs (`signup_period_over` when every public open shift has ended or its signup window has closed), a shift summary (accepting / total / not public) and what confirming still needs, as `EventReadinessCode` values.

## Permissions

| Permission                | Allows                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `events.read`             | Confirmed and closed events with programme, planning, files and staffing counts. No drafts.                   |
| `events.manage`           | Create, edit, confirm, complete, cancel, delete, publish; sessions, tasks and files. Sees drafts.             |
| `events.staffing.manage`  | Shifts with their positions and eligibility, duplicate shifts; helper names and contacts. Sees drafts.        |
| `events.assign`           | Assign, move, cancel and link helpers, override an overlap (audited); helper names and contacts. Sees drafts. |
| `events.signup`           | Join and leave places in confirmed events for yourself.                                                       |
| `events.read_assignments` | Names (never contact details) of the other helpers.                                                           |

Drafts answer 404 to everyone without an organizer permission, in the list, the detail and every sub-resource. Migration 00060 granted `events.signup` to roles with `open_days.signup` and `events.read_assignments` to roles with `open_days.read_assignments`, `events.staffing.manage` or `events.assign`, copying each grant's scope and assurance.

## Members: helper view, join and leave

`GET /events/{id}/participation` is the participant view: the caller's own active assignments (with `canLeave`) and every shift with status open or closed, each position with filled/required, the caller's assignment, `joinable` and otherwise a `reason` (`no_permission`, `closed`, `not_open`, `opens_at` + `opensAt`, `already_joined`, `full`, `roles_only` with `roleNames`). A shift marked `eligibleOnly` is left out for members who could not take any of its positions (missing role or training, or no `events.signup`); organizers (`events.manage`, `events.staffing.manage`) and the shift's own helpers always see it. Co-helper names are included only with `events.read_assignments`, `events.staffing.manage` or `events.assign`; overlaps are checked when joining.

- `POST /events/{id}/shifts/{shiftId}/requirements/{requirementId}/join` (`events.signup`) takes a place for the caller's own person under the capacity, role, window, duplicate and overlap rules, never with an override. 409 codes: `signup_not_open`, `signup_closed`, `already_assigned`, `person_not_eligible`, `requirement_full`, `assignment_conflict`.
- `POST /events/{id}/assignments/{assignmentId}/leave` (`events.signup`, body `expectedVersion`) gives up one's own active place while the event is open and the shift has not ended (409 `event_read_only`, `shift_ended`). Other people's assignments answer 404.

Both are audited (`event_assignment.joined`, `event_assignment.left`). The event row lock serializes every assignment change of an event, so capacity holds under concurrent joins.

## Signup rules and attendees

Helper positions and registrations share one set of rules: **who** (any member, members with one of some roles, plus required trainings, where a training record as trained or trainer counts) and whether **people without an account** may sign up on the public page, either with a name and an e-mail address confirmed by a six-digit code (`verified`) or without any details (`anonymous`, only counted). Public signup without an account needs eligibility "anyone" and a listed position. For a registration its own public signup setting decides; the event's public signup switch ("Helper signup") applies to helper positions only. A shift is public when it is marked public or any of its positions is listed.

- `GET /event-trainings` lists the trainings a position or registration can require (`events.manage` or `events.staffing.manage`).
- `GET|POST /events/{id}/attendance`, `PUT|DELETE /events/{id}/attendance/{attendanceId}` read and manage registrations (`events.manage` for changes). The list carries the caller's own registration and what they miss to register; attendee names need a helper-name permission, e-mail addresses `events.staffing.manage` or `events.assign`. A registration with active attendees cannot be deleted (409 `attendance_has_attendees`).
- `POST /events/{id}/attendance/{attendanceId}/register` (`events.signup`) registers the caller; 409 `registration_closed`, `event_read_only`, `person_not_eligible`, `training_missing`, `registration_full`, `already_registered`. `POST …/attendees` (`events.staffing.manage` or `events.assign`) registers someone else, ignoring roles and trainings but not capacity. `POST /events/{id}/attendees/{attendeeId}/cancel` cancels one.
- Public: `POST /public/events/{publicId}/email-codes` mails the code (15 minutes, five attempts, only a digest is stored), `POST /public/events/{publicId}/attendance/{attendanceId}/registrations` registers (every refusal is 409 `signup_unavailable`; a wrong code 422 `email_code_invalid`) and returns a one-time management link for registrations with an e-mail address, `POST /public/event-registrations/current/cancel` cancels with that link's token. Public helper signups at a `verified` position need the code too. A code is only mailed while the event is confirmed with its public page and public signup on (the answer is the same either way), is used up when it is checked and becomes usable again if the signup is refused, so one code confirms one signup. Registration on the public page also needs the programme item or shift to be public and not cancelled. A cancelled registration without an account keeps no personal data; members' e-mail addresses are read from the person, not copied.
- Attendees' personal data is erased with the person and, like external helper signups, after `EVENT_SIGNUP_RETENTION`. Audit events carry IDs only.

## Lists

`GET /events?scope=upcoming|planned|drafts|past&search=&ownerPersonId=&page=&pageSize=` (`search` is a case-insensitive substring match on the internal name, public title, location and the organizer's full name) pages events by date: `upcoming` holds confirmed events that have not ended (earliest first), `planned` the upcoming events together with the drafts (drafts last, organizers only), `drafts` the drafts (organizers only; empty otherwise), `past` completed and cancelled events and confirmed events that have ended (latest first). Without an organizer permission `past` lists only events the caller helped at. Every item carries the staffing counts, `openPlaces`, `tasksOverdue`, `goLive` and the caller's own shifts (`myShifts`).

`GET /event-participation` returns the participant view (see above, with the event's registrations in `attendance`) of the next upcoming confirmed events (at most 50) with each event's name and location, for the shift list across events.

## Organizers

- **Programme.** `POST /events/{id}/shifts` and `PATCH /events/{id}/shifts/{shiftId}` save a shift with its complete list of positions in one transaction: a position with `id` is updated, one without is created and a missing one is deleted. Removing a position with any assignment history fails with `requirement_has_assignments`; fewer places than active helpers fail with `requirement_below_assignments`. Shifts are returned with their positions. `POST /events/{id}/shifts/{shiftId}/duplicate` copies a shift and its positions as a draft without helpers.
- **Create.** `POST /events` takes an optional `firstSession` that is created in the same transaction; new events are drafts.
- **Colour.** An event may have a `color` (`#rrggbb`, stored lower-case), chosen with a colour picker on create and in Edit details; without one the app derives a colour from the event id. Lists of shifts across events carry it as `eventColor`.
- **Helpers.** `GET /events/{id}/helpers` groups the active assignments by helper (person, else e-mail or name) with their shifts, sources and override markers, and lists what needs attention: public signups not linked to a person (with matching people for `events.assign`) and overridden overlaps. It needs a helper-name permission; contact details need `events.staffing.manage` or `events.assign`. Assign, move, cancel and link stay at `/events/{id}/assignments`.
- **Tasks.** `GET /events/{id}/tasks?mine=&overdue=&includeDone=` filters by assignee, overdue (open and past its due time) and done. Tasks carry the assignee's display name (`assigneeName`, null when the person was deleted).

## Screens

- **Events home** (`/events`). Tabs Upcoming events (every shift of the coming weeks across events with all its positions, also those the member cannot take, and the registrations for whole events and programme items with Register and the avatars of who is coming (clicking one shows the attendees by name), grouped by week, one-click Join and Leave with Undo, rows tinted with the event colour), Short-staffed (shifts with open places) and, for organizers only, Events: a server-paged table of planned events (drafts included) or past events with search, filters My shifts and Past events, owner filter and Create event in the toolbar, and a side panel with staffing, registrations and open tasks. Clicking a shift opens a panel with its helpers, Assign and who may sign up.
- **Event page** (`/events/:id`), one page for everyone. The header shows the staffing. **Schedule** lists the days with programme items heading their linked shifts, positions with filled places and Join or the reason, and attendee registrations; clicking a programme item or a shift shows it in the side panel with its actions (a programme item with its registration settings, who is coming by name and its linked shifts; the whole-event registration bar opens the same panel); organizers get Add (programme item or shift), Registration and Select mode with a bulk panel (times, places, rules, public visibility, delete). **Tasks** (`events.manage`) groups tasks by due date (Overdue, This week, Later, No due date, Done) with the task in a side panel. **Properties** (`events.manage`) holds the event details, lifecycle actions, Go live, files and the public page settings beside a preview of the public page.
- **Public page** (`/events/public/:publicId`) renders outside the app shell with Attend this event, registration on programme items and helper signup with an e-mail code or anonymously; `/events/registration/manage#token=` cancels a registration.

## Integrations

- The personal dashboard's Coming up lists the person's shifts of confirmed and completed events.
- The signage calendar shows the next public session of every published draft or confirmed event.
- Every change writes its audit event in the same transaction and never records personal data.

## Dashboard

- **Next up** lists free places in events that start within the open-day warning window (14 days for people who do not staff open days): joinable positions of open shifts and registrations with room that the person may take, each with Join or Register. It uses the participation view, so the same visibility rules apply.
- **Pinned events.** People with `events.manage` pin an event on the Properties tab ("Pin to dashboard"; `pinned` in `UpdateEventRequest`, stored as `events.pinned_at`). Pinned events that are confirmed and still upcoming head the dashboard pinboard for everyone who reads events, with their next date, free places and a link.

## Invitations

- Organizers (`events.manage` or `events.staffing.manage`) invite people to attend: an invitation goes to one registration (the whole event, a programme item or a shift) of a confirmed event. Invite people from a registration in the schedule's side panel (the whole-event bar or a programme item) or from the **Invitations** tab, by name, by role, or both, with an optional message (at most 500 characters, sent with the notification only and not stored). Drafts take no invitations, and closed events cannot be changed.
- A role invites everyone who holds it when the invitation is sent; people who get the role later are not invited, and nobody is uninvited when a role is removed. Only people with an enabled account that may read events are invited: someone named directly without one is refused, role holders without one are left out and counted (`withoutAccess`). The master role cannot be invited. Each person gets one row per registration in `event_invitations`, so inviting again skips them.
- An invitation stands in for the registration's role and training rules: invited people can register even where those rules leave them out (capacity still applies). Their answer: **accepted** while they are registered, **declined** after Decline (`POST /events/{eventId}/attendance/{eventAttendanceId}/decline`) or after cancelling their registration, otherwise **no answer**. Registering after declining counts as yes.
- Invited people see "You're invited" with Register and Decline in the registration's side panel and an Invited tag on the registration in Upcoming events (`invitation` on each registration in the participation view, `invited` on the event while one is unanswered). The Invitations tab groups the invited people by registration with their answer, filters by answer and withdraws invitations (withdrawing tells nobody and keeps a registration).
- Every newly invited person raises the notification trigger `event_invitation` (recipient `self`; placeholders person, event, item, day, time, by, message). No rule is seeded: create one in the notification rules to send the invitation, for example in-app and by e-mail.
- Migration 00178. Invitations go with the event, the registration or the person (cascade), are part of the "Event planning content" privacy category (the data-subject export lists them) and move with a person merge.
