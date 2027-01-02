# Semester staffing and the personal dashboard

The lab is run by its members, the supervisors. There are no employees and no front desk: supervisors staff the open days, run the machines and take payments. Guests are students who come on open days. The app is built for supervisors; what anybody sees follows their permissions, so the guest view can change without a redesign.

## Membership

Every person holds exactly one **membership**: **Supervisor**, **Trainee** or **Visitor**. They are system roles (`roles.system_key` `supervisor`, `trainee`, `visitor`) with fixed names that cannot be renamed or deleted; their permissions stay editable like those of any role, only `master` is locked. `master` and all other roles are _extra roles_ on top of the membership. Authorization never reads the names; the system key identifies the role.

- The database guarantees the rule: a deferred constraint trigger checks at commit that a person has exactly one membership role, and an insert trigger on `people` gives every new person Visitor, so every creation path (manual, kiosk enrollment, SCIM, OIDC sign-up, bootstrap) needs no code of its own.
- **Changing it.** `PUT /people/{personId}/membership` (`people.roles.assign`, the usual privilege-subset check for the new and the old membership role, audit `person.membership_changed` with the old and new membership only) swaps the role in one transaction. Becoming a Visitor also removes the person's open-day assignments that have not started (and notifies them, see [notifications.md](notifications.md)). Assigning a membership role through the generic role endpoints switches the membership the same way; removing one directly answers 422 `membership_required`. People merge and SCIM role transfer keep the highest membership (supervisor over trainee over visitor).
- **Promotion.** Nothing is promoted automatically. After the number of open days as trainee set in the rules the Leitung sees the trainee marked _Ready for supervisor_ and switches the membership by hand ("Change membership" on the staffing page). The former `POST /people/{id}/promote-to-supervisor` no longer exists.
- Only supervisors and trainees staff; visitors have no minimum and no places.

## Staffing rules

One set of rules (`GET /staffing-rules` with `supervisor_dashboard.read` or `open_days.manage`, `PUT /staffing-rules` with `open_days.manage` and an `expectedVersion`; changes are audited) replaces the former open-days settings page and the staffing fields of roles. The rules live on People › Staffing › Rules.

| Rule                | Meaning                                                                                                                                                                      |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supervisor minimum  | Open days a supervisor must staff per semester, 0 to 20 (default 2; 0 switches the minimum off).                                                                             |
| Trainee minimum     | The same for trainees, 0 to 20.                                                                                                                                              |
| Trainee ready after | Open days staffed in a trainee place before the staffing page marks a trainee as ready for promotion, 1 to 20 (default 3).                                                   |
| Warning window      | Days ahead in which an empty supervisor place counts as urgent, shows on the dashboard as a free place for the person's kind and notifies supervisors, 1 to 60 (default 14). |
| Count by            | `timeslot` counts every staffed timeslot, `open_day` counts every open day with at least one staffed timeslot. With one timeslot per day both are the same.                  |
| Default deadline    | The sign-up deadline of a period that sets none: `period_end` (default) or `two_weeks_before_end`. A deadline set on the period always wins.                                 |
| Exceptions          | A minimum (0 to 20) per **extra** role. Membership roles cannot have one.                                                                                                    |
| Excusals            | Per person and period, see below.                                                                                                                                            |
| Room access         | What a person needs to earn room access and whether trainees can, see [Room access](#room-access).                                                                           |

**Minimum of a person.** The membership's minimum, or the lowest exception among the person's extra roles when that is lower (an exception of 0 switches the minimum off for its holders); an excusal for the period overrides both with 0. This is resolved in one place (`staffing.Minimums`) and used by the status, the staffing page and the dashboard's semester tile. The minimum source (`membership`, the exception's role name, or `excused`) is part of every row. An exception applies to everybody holding the role at once. The rules travel with the configuration export (`staffingRules` section, see [configuration-transfer.md](configuration-transfer.md)).

**Excusals.** The Leitung excuses a person from the minimum of one period with a reason (up to 500 characters): `PUT` or `DELETE /open-day-periods/{periodId}/excusals/{personId}` (`open_days.manage`). The reason is visible with `supervisor_dashboard.read` only, is part of the person's data export, is deleted with the period or the person, and never copied into the audit event.

## Semester standing

- **Semester.** A semester is an open-day period. The current semester is the non-draft, non-archived period whose dates contain today; otherwise the next upcoming one, otherwise the most recent past one. The semester carries `signUpBy`, the date shown in the dashboard's "Sign up for … more by …" hint: the period's own sign-up deadline, else the rules' default deadline.
- **Counting.** Being signed up is enough: staffed (ended) plus booked (upcoming) open days, as the rules count them, reach the minimum, and supervisor and trainee places both count, so a trainee promoted mid-semester keeps their open days. Missing the minimum costs room access; see [Room access](#room-access).
- **Status per person.** `fulfilled` (staffed plus booked reach the minimum), `missing` (n missing), `ready` (a trainee with enough open days staffed as trainee), `excused`, `no_minimum` (minimum 0 without an excusal).
- **Warnings.** Only empty supervisor places make an open day short-staffed; empty trainee places never warn.

## Supervisor staffing page

People › Staffing (`/people/staffing`, `supervisor_dashboard.read`) has two tabs. **People** lists everyone with the supervisor or trainee membership, and visitors who still have room access; **Rules** holds the staffing rules and exceptions (editing needs `open_days.manage`).

Above the table, **to-do cards** list who has earned room access and should get it, who no longer has earned it and should lose it, and which trainees are ready for supervisor, each with the reason and the one action needed. A card shows three people; "Show all" filters the table to everybody on it. An empty card disappears.

The table shows room access (with the date it was recorded), open days against the person's own minimum, and last and next open day, and marks unconfirmed Lab Rules. People whose recorded access does not match what they earned come first. It has pagination, column sorting and CSV export. "Below minimum", "Trainees" and "Access not recorded" are one-click filters; the Filters button (red count) offers to-do, room access, system role, open days, extra role, **training** and lab rules. The search matches name, roles, working groups, training categories, access, status and lab rules label. The panel offers Room access, System role, Open days, Training and Lab rules; "Show all" of a to-do card stands as a tag in the toolbar like any other filter. The training filter uses the competency categories of the person's training records (trained or trainer, active categories and trainings only, see [trainings.md](trainings.md)); every row of `GET /supervisor-dashboard` carries them as `competencies`, readable with the same `supervisor_dashboard.read` permission. Working groups are part of a row only with `working_groups.read`.

Selected rows can be handled together: record access given or taken away (`open_days.manage`) and make several trainees supervisors (`people.roles.assign`). The dialog ticks the trainees who are ready; anyone else needs a deliberate tick.

A fixed detail panel (beside the table from 92 rem, a bottom sheet below) shows whether the person has access and how far they are with their open days, and in tabs the conditions for room access with the access history (Access), the open days with up to four earlier semesters (Open days), and contact, Lab Rules and all trainings (Details) (`GET /supervisor-dashboard/people/{personId}`; the e-mail address only for people who may read the person). Depending on permissions it offers: recording room access with a note, assigning the person to an open day, removing an upcoming assignment, changing the membership and excusing them for the semester. `GET /supervisor-dashboard?periodId=` evaluates another period (a draft only for `open_days.manage`); room access always follows the current semester.

## Room access

Doors are opened by a separate access system that the app is not connected to. The app keeps two things apart: whether somebody **has** access right now, which is recorded by hand, and whether they have **earned** it, which it works out.

- **Recording.** `POST /room-access-entries` (`open_days.manage`) records for up to 200 people that access was given or taken away, with an optional note (up to 200 characters). A person's latest entry is their current state; without one the state is _not recorded_. People who already have the state get no new entry. `POST /room-access-entries/withdraw` removes entries recorded by mistake (the page's Undo), but only a person's latest one. Both write audit events without the note.
- **Earned.** Supervisors, and trainees when the rules say so, have earned access when they meet every condition switched on in the rules: open-day minimum of the current semester reached (signed up is enough; excused people and people without a minimum count as reached), current Lab Rules confirmed when they are required, profile photo uploaded. By default trainees can earn it and the photo is not needed.
- **To give.** No access is recorded and the person has earned it.
- **To take away.** Access is recorded and a condition is not met. Open days alone only count after the sign-up deadline of the semester. Because that deadline is by default the last day of the semester, a missed minimum still counts after the next semester has begun, until the person has signed up for enough open days again or access is given to them anew.
- **Visitors** are listed only while they are recorded to have access, so it is not forgotten when somebody leaves the team.

Recorded as having no access, a person can only read in the app and sign up for open days and events; _not recorded_ restricts nothing. See [Without room access](authorization.md#without-room-access).

The history is part of the person's data export, moves with a people merge and is deleted with the person.

## Person page and own profile

`/people/{personId}` and `/profile` share one layout. Overview collects what matters at a glance: what is missing (room access earned and not given, no way to sign in, a required picture, Lab Rules to confirm), each with the one button that settles it; the open days of the semester and room access; trainings; the latest jobs (not on the own profile); and the details, which are edited in place. Another tab holds the account and roles, on the own profile the ways to sign in, and another the [notification settings](notifications.md). Both have a Statistics tab, see [below](#statistics-of-a-person).

- `GET /people/{personId}/makerspace-status` also returns `staffing` (the person's row of the Staffing page), `workingGroups`, `organizations` and `lastVisitOn`. People see all of it about themselves; about somebody else `staffing` needs `supervisor_dashboard.read`, `workingGroups` needs `working_groups.read`, `organizations` needs `organizations.read` and `lastVisitOn` needs `attendance.read`. A part the caller may not see is left out.
- `GET /people/{personId}/balance` (`orders.read` with `people.read.all`, or `people.read.self` for oneself) returns what somebody still has to pay, in the shape of the own balance below. The Attendance page shows it for the people who are here.
- `GET /people/{personId}/statistics` (`people.read.all`, or `people.read.self` for oneself) returns the figures of the Statistics tab, see [below](#statistics-of-a-person).
- Visits are deleted at check-out, so there is no history of visits, only the date of the last one.

## Personal dashboard

The dashboard (`/dashboard`, the landing page) is about the signed-in person and comes from `GET /me/dashboard`, which is always scoped to the session. A section is present only when the person may see it:

| Section                                                                                                                                                                                                          | Shown when                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Next up: the next open-day duty, event shift or event the person attends, with who else is there (not for events they only attend), what follows, and free places of the person's kind within the warning window | the person is a supervisor or trainee and has `open_days.read`                                                           |
| Semester: progress against the person's own minimum (`staffing.minimum`, with excusal and counting rule)                                                                                                         | as above                                                                                                                 |
| Open balance and Pay now                                                                                                                                                                                         | `orders.read`; paying needs `payments.read` and `payments.record`, paying jobs also `orders.write` and `orders.finalize` |
| Pinboard                                                                                                                                                                                                         | `working_groups.read`                                                                                                    |

On a wide window the pinboard takes two thirds on the left; Next up, the semester and the open balance stand on the right, in this order. On narrower windows they come first and the pinboard follows with the full width.

Next up names who else is in the same timeslot or shift: for open days with `open_days.read_assignments` (from `GET /open-days/{openDayId}`, with pictures), for event shifts with `events.read` and one of `events.read_assignments`, `events.staffing.manage` or `events.assign` (from `GET /events/{eventId}/participation`, names only). Open days can be left with `open_days.signup`, event shifts and registrations with `events.signup`; `assignmentVersion` of an event shift in `comingUp` is the version `POST /events/{eventId}/assignments/{eventAssignmentId}/leave` expects and is absent once the event is completed.

In the semester tile every open day of the person is a small calendar sheet that leads to its day (`staffing.days`, counted as the rules say): green with a tick when staffed, in the brand colour when signed up, dashed when missing. The field beside it is green once the minimum is reached and yellow with what is missing and by when before that. Next up lists everything in two short lines: the time below the date, and below the title the place on an open day (`placeKind`) or the shift and position in an event (`shiftName`, `positionName`). Events the person attends (`event_registration`), by their own sign-up or an accepted invitation, are listed with the programme item (`registrationName`) or "Attending"; a registration for a whole event appears once, with the next programme item. People without a staffing level see their Lab Rules status, the next open days and what they signed up for in place of Next up.

Supervisors and trainees recorded as having no [room access](#room-access) see a dashboard of their own instead: a yellow field says so and since when, beside it stand the conditions of the rules they do not meet yet (from `GET /people/{personId}/makerspace-status`) with a button to the open days, and then the open balance. It has no Pay now, because recording payments needs room access; the tile says that they can pay on an open day. Once every condition is met it says that access comes by the end of the week. The app does not give it, so somebody has to work through the to-do card on the Staffing page every week. Visitors without room access and people whose access is not recorded keep the normal dashboard.

The page title greets the person by the time of day ("Good morning, Lena"). In `funGreetingShare` of a hundred visits a playful greeting from the branding configuration (Settings › Communication & appearance › Branding & legal, "Playful greetings", English, up to 50 lines of 120 characters) replaces it: a greeting containing `{name}` gets the first name in its place and stands alone; one without stands alone too. The choice is made once per visit in the browser; nothing is stored.

### Statistics of a person

Profile › Statistics shows the rest of `GET /me/dashboard`; the figures are only about the signed-in person:

| Section                                | Shown when                                                |
| -------------------------------------- | --------------------------------------------------------- |
| Open days, event shifts and membership | a supervisor or trainee membership, or `open_days.signup` |
| Jobs, machine time and material used   | as above, with `machine_jobs.read`                        |
| Recent jobs                            | `machine_jobs.read`                                       |
| Recent orders                          | `orders.read`                                             |

Statistics cover all time; time spent in the space cannot be tracked, so there is no statistic based on it. They hold the person's membership role with the time it was assigned (`membership`; earlier roles are not kept), the open days and event shifts they worked with their scheduled hours and the start of the latest one (`lastStaffedAt`), and, with `machine_jobs.read`, figures of the jobs they are the customer of: jobs, came out right, failed (fully or in part), machine time in total and for the three machines with the most of it, material in grams (Benchys) and the five material types used in the most jobs with their active usage in the base unit of the type (g, mm, cm², ml or pieces), and jobs per month. Nothing in the own statistics is about other people.

People › person › Statistics shows the same tab about somebody else, from `GET /people/{personId}/statistics`. Each part needs the permission that shows it elsewhere; a part the caller may not see is left out, and `lastStaffedAt` counts only the parts shown:

| Section                              | Needs beside `people.read.all`                                                               |
| ------------------------------------ | -------------------------------------------------------------------------------------------- |
| Membership                           | nothing                                                                                      |
| Open days                            | `supervisor_dashboard.read`                                                                  |
| Event shifts                         | `events.read` with `events.read_assignments`, or `events.staffing.manage` or `events.assign` |
| Jobs, machine time, material, recent | `machine_jobs.read`                                                                          |
| Recent orders, order of a job        | `orders.read`                                                                                |

Open days and the date the membership role was assigned are shown for everybody, also for people the Staffing page does not list.

### Open balance and paying

The balance is always shown (also at €0.00), with its two parts as a bar: finalized orders of the person that still have money outstanding and no active wiRef invoice request, plus their own completely priced jobs that are not on any order. "Pay now" opens a dialog with everything ticked; unticking pays a subset or a single order. Supervisors record payments for their own orders themselves.

`POST /me/payments` does everything in one transaction: it puts the selected jobs on one new order and finalizes it, then pays every selected order in full with the entered cash or card payments, recorded by the session person, with the same audit events as at the sales counter. The client sends the total it showed; if the server's total differs the request fails with `payment_total_changed` and the dashboard reloads. Orders or jobs that are not the person's, already paid or invoiced fail with `order_not_payable` or `job_not_payable`. A repeated `operationKey` returns the first result.

A card slip that pays several orders is stored as numbered receipts (`payments.split_part`) sharing the terminal reference; recording the same slip again is still refused.
