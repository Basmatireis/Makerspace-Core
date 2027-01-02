# Training records and open-day competencies

Training records say who completed which training. Open days derive from them which areas of support the assigned supervisors bring, and show these publicly as competencies, without ever saying who brings them or who may train others.

## Model

- **Competency** (`competency_categories`): what may be shown publicly, for example "3D printing" or "Laser cutting". Its name is the public label. It has an internal description, a sort order, an active flag and `showOnWebsite` (migration 00180, on by default): when off, the public website, `GET /public/open-days` and its calendar leave it out, while the app and signage in the makerspace still show it. `websiteIcon` and `websiteDrawing` (migration 00198) choose how the website draws it, from the ones the website has; null lets the website pick both by the name, and the form shows what that will be (`suggestedLook`, the same rules as in the website). `GET /public/website/calendar` returns the choices, `GET /public/open-days` does not.
- **Training** (`trainings`): an internal course type, for example "Bambu Lab H2D – operation". It feeds one or more competencies (`training_competencies`) and may name the processes it covers (`training_processes`, `processIds`, informational only). It has a description, a sort order and an active flag.
- **Training record** (`training_records`, one per person and training): `trained` or `trainer`, with an optional completion date and internal notes. **Not trained is the absence of a record**; the API reports it as `not_trained`. `trainer` includes `trained`: the person completed the training and may give it. Records hang on people, so people without accounts can hold them, and hard-deleting a person deletes their records.

Schema: migration 00071.

## Rules

- **Deactivating** a training or competency keeps its records and links, but it no longer counts for open days. An inactive training takes no new status: its records can only be removed or have their date and notes corrected (409 `training_inactive`). Reactivating restores everything.
- **Deleting** is only possible while nothing uses the entry: a training nobody holds a record of (else 409 `training_in_use`), a competency no training feeds (else 409 `competency_category_in_use`).
- **Changing the own status needs `training_records.update.self`** (403 `training_record_self` without it, even with `training_records.update` and for the master only if the role lacks it; the master holds every permission). Changing another person's status needs `training_records.update`; `.update.self` alone does not allow that. Trainers get no automatic right to record trainings.
- Every status change writes an audit event in the same transaction: `training_record.trained`, `.trainer`, `.updated` (only date or notes changed) or `.removed`, with resource type `training_record`, the person as resource and `personId`/`trainingId` as metadata. Notes and dates are never copied into the audit.

## Permissions

| Permission                     | Allows                                                                                             |
| ------------------------------ | -------------------------------------------------------------------------------------------------- |
| `trainings.manage`             | Create, edit, deactivate and delete trainings and competencies.                                    |
| `training_records.read.self`   | Read the own training status, without internal notes. Also reads the training catalogue.           |
| `training_records.read.all`    | Read everybody's training status with internal notes. Also reads the training catalogue.           |
| `training_records.update`      | Set another person's status; also reads everybody's records, because the editor needs them.        |
| `training_records.update.self` | Set the own status; also reads the own records with internal notes, because the editor needs them. |

The derived open-day competencies need no extra permission: they are visible wherever the open day is. The same categories per person (`competencies` in every row of `GET /supervisor-dashboard`, `trainings.PersonCompetencies`) are readable with `supervisor_dashboard.read` and drive the Training filter of People › Staffing; inactive trainings and categories do not count.

## Open-day competencies

`trainings.OpenDayCompetencies` is the single place of the rule. For each open day it takes the people in **supervisor** places (trainee places do not count), their records with `trained` or `trainer` for **active** trainings, and the **active** competencies those trainings feed; the result is deduplicated and ordered by sort order, then label. Cancelled open days and open days without a qualified supervisor get an empty list. Nothing is stored on the open day: assignment changes, record changes and changes to trainings or competencies show at the next read.

The competencies are planned support, not a guarantee: the assignment can still change, and a competency says nothing about whether a particular machine works.

| Where                                         | What                                                                                                                                                                                                                                          |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /open-days/{id}`, the period schedule    | `competencies: [{id, label}]`; the open-day page shows "Planned support".                                                                                                                                                                     |
| `GET /public/open-days`                       | `competencies: [{id, label}]` per open day of a published period.                                                                                                                                                                             |
| `GET /public/open-days/calendar.ics`          | `DESCRIPTION:Planned support: 3D printing, Laser cutting` when there are any. `DTSTAMP` is the feed's generation time; `LAST-MODIFIED` and `SEQUENCE` stay on the open day's own version, because a description change is not a rescheduling. |
| Signage live data and `GET /signage/calendar` | `openDays[].competencies: [label]` (see [signage.md](signage.md)).                                                                                                                                                                            |
| Dashboard                                     | The next open days show the competency tags.                                                                                                                                                                                                  |

Public output never contains people, training names or IDs, notes, or whether someone is a trainer. Integration tests assert this for JSON, ICS and signage. When only one supervisor is assigned, the competencies of a day reflect that person's trainings; the public cannot tell who that is, and inside the app only people with `open_days.read_assignments` see the names.

## API

- `GET /competency-categories`, `POST /competency-categories`, `PATCH`/`DELETE /competency-categories/{id}`
- `GET /trainings`, `POST /trainings`, `PATCH`/`DELETE /trainings/{id}` (`PATCH` replaces both link lists)
- `GET /people/{personId}/training-records`: every active training plus inactive ones the person holds a record of.
- `PUT /people/{personId}/training-records/{trainingId}`: `{status, completedOn?, notes?, expectedVersion?}`. Send the record's `version` as `expectedVersion`, or omit it when the person had no record; a mismatch answers 409 `stale_write`. `not_trained` deletes the record and takes no date or notes.

## User interface

- **People › person**: a card lists what the person is trained on. With `training_records.update` the status is changed in the list, "Record training" adds one, and "Date and notes" opens the completion date and internal notes. Setting a training back to Not trained asks first, because it deletes the record. For oneself this needs `training_records.update.self` instead.
- **Profile**: the own trainings, read-only with `training_records.read.self`, editable with `training_records.update.self`.
- **Settings › Lab operations › Trainings & competencies** (`trainings.manage`): the trainings with their competencies and processes, and the competencies with public label, sort order, active flag, and icon and drawing for the website.

## Configuration transfer

Trainings and competencies are part of export and import (sections `competencies` and `trainings`, see [configuration-transfer.md](configuration-transfer.md)). Training records are personal data and never exported.

## Later

Not part of this version: open-day exclusions (a competency is not offered although someone qualified is assigned), comparing with machine status, expiry dates, course organisation, and granting rights from trainer status.
