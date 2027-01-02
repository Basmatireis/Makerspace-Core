# Working groups

A working group is a team of members that looks after machines and places of the makerspace. Each group has:

- a **name** (1–80 characters, unique ignoring case) and a **description** of what the group looks after (up to 500 characters),
- an optional **chat link** (an `https://` URL) to the group's chat, shown only to members of the group and to people who manage working groups,
- at most one **lead**, who is always a member; a group can be created without lead or members and get them later,
- **members**; a person may belong to several groups,
- the **machines** it looks after; a machine belongs to at most one group, chosen in the settings of the machine,
- **places**: free-text names without a machine, such as "Soldering corner".

## Who may do what

| Operation                                                    | `working_groups.read` only | Lead of the group | `working_groups.manage` |
| ------------------------------------------------------------ | -------------------------- | ----------------- | ----------------------- |
| See groups, leads, member names, machines and places         | yes                        | yes               | yes                     |
| See the chat link                                            | only as a member           | yes (is a member) | yes                     |
| Edit description and chat link                               | no                         | own group         | any group               |
| Add and remove members                                       | no                         | own group         | any group               |
| Choose the group of a machine, add, change and remove places | no                         | no                | yes                     |
| Create, rename and delete a group, choose the lead           | no                         | no                | yes                     |
| Everything the lead of a group may do (see below)            | no                         | own group         | every group             |

Being the lead is data scope, not a permission: it only counts for people who also hold `working_groups.read`. The system grants `working_groups.read` to every role except master and the Visitor membership role (migration 00148); `working_groups.manage` is granted to no role, the master role holds every registered permission. Every operation answers 403 without `working_groups.read`, and an unknown group answers 404.

**Management acts as the lead of every group.** Holders of `working_groups.manage` (master and management) are treated like the lead of each group throughout: inside scope for tickets, to-dos and notes, and the lead's part of the money side too. They see every group's purchases, projects, bookings and budget figures (without the period total and the kept-back amount, which stay with finance managers), request purchases and start projects for any group, edit, hand in, complete and delete projects like the lead, and hand in receipts. Deciding stays with `working_group_finances.manage`: approving and declining purchases and projects, collective orders, returning money and bookings.

`createWorkingGroup` takes `leadPersonId` optionally. Without it the group starts with no lead and no members; choose the lead later with `setWorkingGroupLead`.

## Rules

- The lead cannot be removed as a member (409 `working_group_lead_required`); choose another lead first. The previous lead stays a normal member.
- Adding a person who is already a member answers 409 `working_group_member_exists`.
- `PUT /machines/{machineId}/working-group` (`machines.manage` or `working_groups.manage`) says which group looks after a machine; `null` means nobody. Open tickets written while nobody looked after the machine go to its new group, and a maintenance plan loses an assignee who is not a member of it.
- `PUT /working-groups/{groupId}/places/{placeId}` changes name, icon and group of a place. Its status and history move along; tickets stay with the group they were written to.
- Machines and places have an optional `icon` (`ItemIcon` in the contract). Without one the app picks the drawing by the name (`artOf` and `placeArtOf` in `frontend/src/features/machines/machineModel.ts`).
- Group names and place names (per group) are unique ignoring case (409 `working_group_exists`, `working_group_place_exists`).
- Name, description and chat link are changed with optimistic locking (`expectedVersion`; a stale write answers 409 `stale_write`).
- Deleting a group removes its memberships, machine assignments and places.
- Every change and its audit event commit in one transaction. Audit events name the group and the changed fields, never the chat link or place names.
- People with the Visitor membership role cannot be members or leads (422 `person_not_eligible`) and do not appear in the member picker.
- The names of a group's machines are shown to everyone with `working_groups.read`, also without a machine permission. This is intended: the group page says what the group looks after.
- The chat link is an invite link of an external chat. Removing a member does not take it back from them; rotate the link at the chat provider and save the new one.
- Description and place names are visible to every reader. Do not put personal data in them.

## Tickets

A ticket is a problem, request or question for a group (`kind` `problem`, `request` or `question`). Anybody with `working_groups.read` writes one: a subject (1–120 characters), an optional description (up to 2000) and an optional machine or place (else the ticket is "general"). A ticket about a machine or place goes to the group that looks after it, so `groupId` may be left out. `useStatus` (`limited` or `out_of_order`) says how the item can still be used and sets its status in the same transaction. A ticket about a machine without a group has no group and no column; holders of `working_groups.manage` handle it until the machine gets a group. Everybody with read sees every ticket of every group: subject, description, kind, machine, author name, status, followers, assignee and due date.

A person is **inside** a group when they are a member of it or hold `working_groups.manage`; everybody else with read is **outside**.

| Operation                                                             | Outside | Inside |
| --------------------------------------------------------------------- | ------- | ------ |
| Write a ticket, comment publicly, follow and unfollow (not their own) | yes     | yes    |
| Write an internal comment ("only the group and management see it")    | no      | yes    |
| Plan, change, close, decline and reopen a ticket                      | no      | yes    |

- Status: `new` (the group's inbox) → `planned` → `done` or `declined`. **Plan** moves a new ticket into one of the group's columns with an assignee (a member of the group, optional), a due date (optional) and the column, all in one call. A planned ticket's assignee, due date and column are changed with `PATCH` under optimistic locking (`expectedVersion`, 409 `stale_write`). **Close** (`done` or `declined`, from `new` or `planned`) takes an optional answer that is stored as a public comment in the same transaction; declining requires one (422). **Reopen** sends a planned, done or declined ticket back to the inbox and clears assignee, due date and column. A call that does not fit the ticket's status answers 409 `working_group_task_state`.
- Following ("I have this too") is idempotent: following twice or unfollowing when not following changes nothing and is not audited. The author cannot follow their own ticket (409 `working_group_ticket_own`). The author is not listed among the followers.
- A `groupId` that is not the group of the ticket's machine or place answers 422 `machine_not_in_working_group`; the assignee must be a member (422 `assignee_not_in_group`); the column must belong to the group (422 `working_group_column_not_found`).
- Removing a member clears their assignments in that group; the tickets stay planned without an assignee.
- A deleted person's tickets and comments stay; author and assignee are then absent ("Former member"). Their follows are deleted.
- The list returns at most 500 tickets, newest first, and can be filtered by `groupId` and `status`. Each item carries `isFollowing`, `isMine` (author or assignee), the number of comments the caller may see and `inside`.
- **Notifications.** A new comment, planning a ticket and closing it raise the notification trigger `working_group_ticket_updated` (see [docs/notifications.md](notifications.md)). Recipients the trigger offers are `author` (the ticket's author, who is not among the followers) and `followers` (the people who have the same problem); the person who made the change is never notified. The application ships no rules: staff build rules on this trigger and so choose the channels, texts and conditions (`change` is `comment`, `planned`, `done` or `declined`; `internal` marks an internal comment), and every recipient's own notification preferences apply as for any rule. Delivery is **restricted to the author and the followers**: a role or a person a rule names, and personal subscriptions, never receive this trigger's events unless they are the ticket's author or a follower, and a recipient who has lost `working_groups.read` is skipped. An **internal** comment is raised only for the author and followers who are members of the group. Placeholders: `{ticket}`, `{group}`, `{change}`, `{by}`; comment texts are never put into a notification. The notification opens `/working-groups/tasks`.
- The follower list is personal data: it is covered by people merge, subject export, the privacy catalog, the staging anonymizer and hard deletion of a person or a ticket.

## Linking work to a purchase or project

A ticket or a to-do may be linked to **one purchase or one project of the same group** (for work that leads to buying something). `PUT /working-group-tickets/{ticketId}/link` and `PUT /working-group-todos/{todoId}/link` take `{expectedVersion, purchaseId?, projectId?}`; sending neither (or `null`) removes the link. Who may edit the ticket (inside the group; to-dos answer 404 outside it) may link it, and only to a target they may see: a member of the target's group or a finance manager, otherwise 404. A target of another group is refused with 422 `working_group_link_other_group`, both ids at once with 422 `working_group_link_ambiguous`, a stale version with 409 `stale_write`. The link change is audited (`working_group_ticket.linked`, `working_group_todo.linked`; ids only) and bumps the version. The database keeps at most one link per task (CHECK) and sets it to NULL when the purchase or project is deleted.

Tickets and to-dos carry `link` `{kind, id, title, status}` only when the caller may see the target (members of the group, management and finance managers; not authors outside the group). Purchases and projects carry `linkedTasks` `[{kind, id, title}]` of the tickets and to-dos linked to them, only for people inside the group (a member or `working_groups.manage`); everybody else gets an empty list.

The ticket and to-do lists (`listWorkingGroupTickets`, `listWorkingGroupTodos`) also carry `latestComments`: the newest three comments of each item, newest first, with exactly the visibility of the detail (internal ticket comments only for people inside the group). They come from one query for the whole list, so the pinboard rows need no request of their own; the single-item detail has the full `comments` list instead.

## Lately in a group

`GET /working-groups/{groupId}/activity?limit=` (default 20, 1–50, newest first) lists the group's recent events, built from the group's own tables and not from the audit log: tickets created, planned and closed, to-dos done, notes pinned, purchases submitted and approved, projects submitted and approved. Each entry has `kind`, `at`, `title` (subject, title, item, project title or note text), `targetKind`, `targetId` and an `actor` where the record knows one (the ticket's author, the note's author, the purchase's requester, the person who handed in or approved a project; absent for planned and closed tickets, done to-dos and approved purchases). Visibility follows the records: the ticket events are public; to-do and note events need being inside the group (a member or `working_groups.manage`); purchase and project events follow the purchase and project lists (a member of the group, `working_groups.manage` or `working_group_finances.manage`). A ticket's planned event carries the time it was planned (`planned_at`, kept when the ticket is changed or linked, cleared when it is reopened or closed); a to-do's done event has no actor.

## To-dos

A to-do is a task of the group: a title (1–160 characters), an optional assignee (a member), a due date (required), a column, an optional machine of the group and an optional `repeatEveryDays` (1–730). What a machine needs regularly is a maintenance plan of the machine instead ([machine-maintenance.md](machine-maintenance.md)); plans that are due stand among the to-dos in the list, not on the board, and link to the machine. To-dos and their comments are visible and editable **only to people inside the group**: for everybody else a single to-do answers 404, lists never contain them, and writing one answers 403 (the group itself is visible to every reader).

- Marking a repeating to-do as done creates, in the same transaction, the next open to-do with the same title, assignee (if still a member), column, machine and repeat rule; the response names it in `nextTodoId`. Its due date is today (in the makerspace time zone) plus `repeatEveryDays`. Reopening only clears the done mark and spawns nothing.
- Without a column a new to-do goes to the group's first column. `PATCH` uses optimistic locking like tickets. Deleting a to-do is a hard delete and removes its comments.
- Comments on to-dos are always internal.

### To-dos of the whole makerspace

A to-do without a group (`groupId` null) belongs to the whole makerspace, for example "Empty the filament bin". It has no column, machine or link, and needs a due date only when it repeats.

- Everybody with `working_groups.read` sees, adds, edits, comments on, ticks off, reopens and deletes them, and may take one or give it back. Assigning somebody else, or taking a to-do away from somebody else, needs `working_groups.manage` or the lead of any group. Deleting comments needs `working_groups.manage`.
- The next one of a repeating to-do is open for anybody again, whoever had taken the last.
- They appear on the [workshop screen](signage.md#workshop-widget), without the name of who has taken them. So do not write names or other personal data into the title; the form says so.

## Columns

Each group has an ordered list of custom columns between the fixed **Inbox** (tickets with status `new`) and **Done** (done and declined tickets, done to-dos); those two are not rows. A new group starts with "To do" and "In progress". The lead or `working_groups.manage` replaces the list with `PUT /working-groups/{groupId}/columns`: entries with an `id` are renamed and reordered, entries without one are created, missing ids are deleted. The open tickets and to-dos of a deleted column move to the first column of the new list. Column names are 1–40 characters and unique ignoring case (409 `working_group_column_exists`); at least one column must remain (422 `working_group_column_required`), at most 20.

## Pinboard notes

A note is a short text (up to 500 characters) with an author. There are three kinds: a group note (only people inside the group see it), a public note of a group (everybody with `working_groups.read` sees it) and a makerspace note (no group; only `working_groups.manage` writes it). People inside a group pin group and public notes. The author, the group's lead and `working_groups.manage` remove a note; notes cannot be edited, remove and pin again instead.

## Status of machines and places

Every machine and place has a status: `ok` (shown as "Working"), `limited`, `maintenance` or `out_of_order`, with an optional note (up to 200 characters) and an optional "back around" date; `ok` clears the note and the date. The change history feeds "days not ok in the last 90".

A machine has exactly one status, stored on the machine itself (`machines.condition`, migration 00172), so it also exists for a machine without a group and stays with the machine, history included, when it changes group. It is set with `PUT /machines/{machineId}/condition` by holders of `machines.manage` or `working_groups.manage` and by the members of the group that looks after the machine. People set it under Workshop › Machines: in the panel beside the list, on the machine page, or by reporting a problem. The dashboard and the working group pages show it and link there. Making an item usable again also closes the problems the person ticks. `GET /working-group-status` says per item whether the caller may change it (`canChange`). A machine in `maintenance` or `out_of_order` is `maintenance` in the machine availability: kiosks and the job form do not offer it, and the machine shows the attention `out_of_order`. Places keep their status in their group; people inside the group change it.

If the public website shows the live state of a machine ([website.md](website.md#public-api)), `maintenance`, `out_of_order` and their "back around" date are public at once; the note never is.

## Budget

HTU gives the makerspace a budget per **budget period** (name, from, until, amount). Management shares it out: every group has a **share** ("Given") per period, and what is not given out is "kept back". Each group's figures are **Spent** (ordered, bought or booked), **Reserved** (approved, not paid yet) and **Free** (given minus both). A period can be closed; a closed period can no longer be changed, and a new period can start with the shares of the previous one. The figures and the purchases are visible only to the members of the group, to `working_groups.manage` (as the lead of every group) and to holders of `working_group_finances.manage` ("finance managers"; the period total and the kept-back amount: finance managers only). Purchases of a project paid from an external source count in neither Spent nor Reserved: the money does not come from the group budget. Members can also read the direct bookings of their groups; bookings are costs a finance manager booked directly against a group's budget (group, text, amount, date). A finance manager can delete a booking or replace its text with "Removed" (`redactWorkingGroupBooking`); both are allowed only in an open period, except the text removal, which also works in a closed one.

## Income from the cash register

Sales money can go into the budget. An **income entry** belongs to a budget period and has an amount, a date, a note (1 to 160 characters), where the money is (`cash`: booked ahead while that was possible, still in the cash register; `bank`: withdrawn from the register), the cash withdrawal that took it out (for `bank` entries made by a withdrawal) and who booked it. Every entry counts in the period's budget at once: the budget total is the total from HTU plus the income, and the income first lands in "kept back" until a finance manager gives it to groups through the shares. Period figures gain `incomeTotal`, `incomeDeposited` and `incomeBookedAhead`, and the budget totals' `totalAmount` includes the income; all of it and the entries are for holders of `working_group_finances.manage` only.

- **Booked ahead earlier.** Money that is still in the register can no longer be booked ahead. Entries from before keep counting in their period's budget and hold their cash in the register (`409 insufficient_cash`) until they are undone: `DELETE /working-group-income/{incomeId}`, in the register panel (`409 income_withdrawn` for a `bank` entry, `409 budget_period_closed` in a closed period). A period with such an entry cannot be closed (`409 income_booked_ahead`). To take the money out for the budget, undo the entry and withdraw with _Into the budget_. `GET /working-group-income?periodId=` lists a period's entries (the current one by default).
- **Withdrawal with a budget choice**: `POST /cash-movements` takes an optional `budget` (`mode` `none` or `new`). `new` creates a `bank` entry linked to the withdrawal in the current period. A choice other than `none` needs `working_group_finances.manage` on top of `cash_movements.record` (`403` otherwise). The withdrawal and its entry are written in one transaction.
- **A linked withdrawal is locked.** A withdrawal that went into the budget cannot be edited or deleted (`409 cash_movement_in_budget`), so the budget cannot drift from the register; the cash register shows such a withdrawal with "into the budget". Mistakes are corrected with a new movement.

The orders do not depend on the working groups: they declare the narrow `BudgetIncome` interface, wired in `httpapi/server.go`; the register lock is always taken before the period lock. Income entries reference people (`created_by_person_id`) and are covered by the people merge, the data subject export (`income`), the privacy catalog and the staging anonymizer (the note is replaced). Audit events `working_group_income.created`, `working_group_income.undone` and, on the withdrawal, `cash_movement.recorded` with the field `budget`. The Budget page shows the budget with From HTU, Income, Given to groups and Kept back, and a tile "Income from sales" with Deposited, Booked ahead (only while there is some), the register's expected amount and a link to the cash register. Migration 00153.

## Purchases

Members write down what the group wants as one or more items (item, link to the shop, number of pieces, price of one piece, optionally an offer or cart file) and say how it is bought (`how`): by the **requester** (`self`, who gets the money back), by the requester **on an invoice to HTU** (`direct`, HTU pays the company) or by the **management** (`central`, a collective order). A purchase may belong to a project; purchases without one belong to a group.

| Status                | Meaning                                                       |
| --------------------- | ------------------------------------------------------------- |
| `planned`             | part of a project that is not running yet                     |
| `wanted`              | waits for the management                                      |
| `returned`            | the management asks for a change, with a reason               |
| `approved`            | may be bought; counts as Reserved                             |
| `declined`            | not approved, optionally with a reason                        |
| `ordered`, `received` | collective order; counts as Spent                             |
| `bought`, `refunded`  | the invoice was handed in; the money arrived. Counts as Spent |

- **Below the project threshold** (€100 in total by default) the management's approval in the app is enough. The threshold counts for the **sum of one request**: several items that reach it together are refused without a project (409 `purchase_needs_project`). A single purchase that reaches it "needs a project" and cannot be approved; "Make it a project" makes a draft of it.
- **Nothing is a dead end.** Until something is bought, the requester, the lead and finance managers change a purchase and the requester deletes it. A returned or declined one is asked for again by saving it. An approved one is asked for again when the item changes or the total grows, unless the plan of its running project covers it or a finance manager makes the change.
- In a running project a purchase that fits into what is left of the plan is approved at once.
- The buttons a person sees come from the `can*` flags of the purchase; the API enforces the same rules.
- Offer, cart and invoice files are PDF, JPEG, PNG, GIF or WebP up to 10 MiB. A finance manager can remove a purchase's personal data (`redactWorkingGroupPurchase`: the item text and link, the files, or both) in any status and in closed periods; no figure changes.

## Collective orders

Finance managers combine approved `central` purchases of one period into a **collective order** and mark it as ordered; the purchases become ordered and count as spent. An order whose total reaches the project threshold names a running project or one of the standing project numbers of the rules. "It arrived" marks the order and its purchases as arrived. Its invoice goes to HTU like every other one, on an Eingangsrechnung (see [Forms of HTU](#forms-of-htu)). Invoice files from before these forms can still be downloaded and deleted.

## Rules

Finance managers set (Projects & purchases › menu › Rules and limits):

- the **project threshold**: from this **total** a purchase or an order needs a project request (default €100),
- the **offers threshold**: from this price **of one piece** an item needs three offers (default €500). Forty spools at €15 cost €600: that needs a project request, but no offers. The limits of HTU above that (€6,000 Wirtschaftsausschuss, €12,000 Universitätsvertretung) count for one item in the same way; the app only points them out,
- what stands on every form for HTU for the unit (its kind and one name for all groups, "Makerspace" by default) and the cost centre manager; without that person no form can be signed or handed in on paper (409 `form_responsible_missing`), and the sign dialog asks for them,
- the **awareness address**, which gets the awareness concepts of projects besides the wiRef,
- the standing **project numbers** (number and label) of requests that were made outside the app,
- the **PDFs of HTU** the app fills in, see [Forms of HTU](#forms-of-htu).

Writes are guarded by a version (`expectedVersion`), so a stale save is refused.

## Projects

A **project** is the plan for a larger spend: title, one text about what it is for, from and until, people taking part, planned income, alcohol, the budget that pays, optionally a working group and an event, and a **cost plan** of items (text, pieces, price of one piece, link, note). Members see the projects of their groups, a project without a group is seen by its requester, and finance managers and `working_groups.manage` see all; for everybody else a project does not exist (404).

- **Budget.** `budget` is a group's budget (not necessarily the group that does the project), the money kept back for everybody (`shared`) or money from elsewhere (`external`, which counts in no group). A finance manager changes it at any time (`setWorkingGroupProjectBudget`), but not while a counted purchase is in a closed period (409 `budget_period_closed`).
- **Offers.** An item whose price of one piece reaches the offers threshold needs **three offers** (shop, price, file). A finance manager can make an exception for a single item (`setWorkingGroupProjectItemOffersWaiver`, recorded in the history); it ends when the lead or the requester later changes the text or price. The other items need a purchase with a link or a file.
- **Checklist.** `checklist.open` must be empty before the project can be handed in (409 `project_checklist_open`).
- **Purchases outside the plan** are listed under "Not in the plan"; whoever may edit the plan puts them in with one click (`addWorkingGroupProjectPurchaseToPlan`).

```
draft → submitted → (wiref →) running → completed
```

- Finance managers **approve**, **return** with a comment or **decline** with a reason. The lead or the requester takes a submitted or declined project back to draft (`reopenWorkingGroupProject`), changes it and hands it in again.
- On approval a project goes to HTU (`wiref`) when its planned total reaches the project threshold or the money comes from elsewhere. Otherwise it runs at once.
- At HTU the plan is locked, because it stands on the signed form. The decision records HTU's number and the offer it chose for each item with offers; the item then costs that offer. HTU can also send the request back (the project becomes `returned`) or decline it.
- When a running project needs HTU only since its budget or plan changed, `requestMissing` says so and a finance manager prepares the Projektantrag (`createWorkingGroupProjectRequestForm`).
- The lead and the requester change the plan while it is a draft or returned; finance managers also while it is submitted or running.
- **Stop** (`stopped`) ends a project in `wiref` or `running`: what was not bought yet is declined, unsent forms are removed, what was bought is still paid.
- **Complete** needs every purchase and the advance to be settled (409 `project_unsettled`); a finance manager may complete it anyway and can reopen it.
- **Delete** works for draft, returned, declined and stopped projects in which nothing was bought. Purchases, forms and files are deleted with it.

**Awareness concept.** A project with people taking part can carry an awareness concept as PDF. The app points to it from 100 people or with alcohol, because the statutes of HTU ask for one then, but does not block. It goes to HTU with the Projektantrag and to the awareness address; attached later, it is mailed right away.

## Forms of HTU

HTU Graz pays only against its own signed forms. The app fills in HTU's **original PDFs** (embedded in `backend/internal/htuforms/originals`):

| Form (`kind`)                         | When                                                       | Signatures                                  |
| ------------------------------------- | ---------------------------------------------------------- | ------------------------------------------- |
| Projektantrag (`project_request`)     | a project that HTU decides                                 | management                                  |
| Eingangsrechnung (`incoming_invoice`) | every invoice: money back, paid by HTU, or from an advance | management                                  |
| Vorschussantrag (`advance`)           | an advance for a project, for all of the costs or a part   | whoever gets the money, then the management |

**The way of a form** is `sign` → `sent` → `done`, or `returned` / `declined` by HTU.

1. **Download, sign, upload.** The app never draws a signature. The person downloads the filled PDF, signs it with an official digital signature (ID Austria) and uploads it. The upload is refused without a signature (`form_not_signed`), with a changed file (`form_signature_broken`) and when the values on it are not those of the form (`form_does_not_match`). A signature that is not a qualified one is accepted with a warning. The check reads what the file itself says; it does not ask the issuer whether a certificate was revoked. "The management" is any holder of `working_group_finances.manage`.
2. **Send.** After a confirmation the app mails the signed form with its attachments to the wiRef address (Settings › Sales & invoicing › Invoicing; 409 `wiref_not_configured` without one). Attachments of a Projektantrag are the cost plan ([PDF template](pdf-templates.md)), the offers, the files of the planned purchases and the awareness concept; those of an Eingangsrechnung are the invoices and the offers of the cost plan items its purchases belong to (Gebarungsordnung 5.9). A form can also be signed and handed in **on paper** (`onPaper`); then nothing is mailed.
3. **Answer.** HTU's answer comes by e-mail or bank transfer, so a finance manager records it: the money arrived, sent back with a reason (correct it, sign it again), or declined.

**Advance.** HTU takes the Vorschussantrag together with the Projektantrag or later. Both work:

- **With the Projektantrag** (`withRequest`): "We need an advance" on a project puts the Vorschussantrag on the hand-in checklist (`advance_missing`; `advance_outdated` when it asks for more than the plan or the transfer day is over). It is filled in with the plan, signed once the management approved the project (the recipient first), and leaves in the same mail; the Projektantrag is not sent before (409 `advance_unsigned`). When HTU sends the Projektantrag back or declines it, that holds for the advance, too. Adding or withdrawing an advance changes the "Vorschuss" field, so a Projektantrag that was signed but not sent needs a new signature. The form carries no project number, because HTU has not given one yet.
- **Later**, while the project runs and has a number: the form goes to HTU on its own.

A project has one open advance, paid to the person who asks. An unsent advance is deleted when the management declines the project or HTU does not decide it.

**Invoices.** "Hand in the invoice" makes an Eingangsrechnung from one invoice and the purchases it covers. A person's invoices for the same project can share a form (up to 8) while it is unsigned. The **original** is the form in which the invoice arrived: a mail or PDF is the original as a file, a paper invoice has to be handed in on paper, and the app says so until it is done. Withdrawing a form opens its purchases again.

**Newer versions.** When HTU publishes a new form, a finance manager uploads it in the rules (`uploadWorkingGroupFormTemplate`). The app checks that every field it fills in still exists (422 `form_fields_missing` lists the missing ones). The built-in form can be restored at any time. PDFs people upload are read with a time limit and without network access. The font of HTU's forms knows Latin-1 only, so other characters are written differently on them (€ as EUR, č as c) and an emoji is left out; the app itself keeps the text as it was typed.

**Account numbers.** An IBAN is typed for each form and never filled in from an earlier one. Only the payee, whoever created the form and finance managers see it and the PDF that shows it. When the money arrived or HTU declined, the IBAN and the signed copy that shows it are deleted; the same happens when the person is deleted.

## Money of an event

An event can have a working group, a budget and a project, each optional and independent of the others (`GET`/`PUT /events/{eventId}/money`, tab **Money** of the event). Most events need a project request, but not all: an organizer can say "Not needed". An event has at most one project. Whoever may see the event but not the project only learns that there is one.

## Data protection

Tickets, to-dos and comments are one privacy category ("Working group tickets and to-dos"): the person links are unlinked when the person is deleted, the texts stay; subject requests export the subject's own tickets, assignments, to-dos, comments and follows (follows name only the group and the time). Audit events name ids and changed fields, never subjects, descriptions, titles, comments or answers. People merge moves tickets, assignments, to-dos and comments to the surviving person and drops follows that would duplicate or follow the merged person's own ticket. The staging anonymizer replaces subjects, descriptions, titles and comments with neutral text. Do not put personal data in tickets or to-dos: visitors can read the titles of makerspace to-dos on the workshop screen, whose player also keeps them for up to 24 hours.

## In the app

- **Working groups → Overview** (`/working-groups`, side navigation, needs `working_groups.read`): one tab per group, the groups of the signed-in person first; the selected group is in the URL (`?group=<id>`). People inside the group (members and management) see stat tiles (People, Open tickets, Open to-dos,), the **Group pinboard** table (unassigned tickets, unassigned to-dos, overdue to-dos with an assignee, then notes newest first; the last three comments sit under a ticket or to-do, "Open" leads to the item on the tickets page via `?item=ticket:<id>` or `?item=todo:<id>`; "Pin a note" in the toolbar), and a side column with the next to-dos, the people (group lead first), the machines and places with their status (read-only, a link to the machine), and the group chat link. Everybody else sees the group's public notes ("Notes from this group", the description as sub line), "Write a ticket", the people and the machines and places with their status (read-only). Without groups, people with `working_groups.manage` get a button to set them up.
- **Dashboard** (people with `working_groups.read`): a lazily loaded **Pinboard** with these groups: **For you** (open tickets, to-dos and maintenance of the signed-in person that are overdue or due soon), **Machines that need attention** (every machine and place that is not ok; the status is read-only and links to the machine) and **To do in the makerspace** (up to five open to-dos without a group) and **Pinned** (makerspace notes, public notes, the group notes of the person's own groups and pinned events). A line below says how many machines are free and in use and links to the list.
- **Working groups → Tickets & to-dos** (`/working-groups/tasks`, needs `working_groups.read`): one combined list of tickets, to-dos and maintenance that is due with the tabs "All groups", "Makerspace" (`?group=makerspace`, the default) and one per group (`?group=<id>`). The top row counts the open items (inbox, overdue, due this week, later) and shows the unassigned and the caller's own items; each of its columns and tiles filters the list. The list groups items by Inbox, Overdue, This week, Next week, Later, No due date and Done; on a group tab `?view=board` shows the board (Inbox, the group's columns, Done) whose cards people inside the group drag between columns (the detail panel's Column field does the same without dragging). The side panel plans, answers, closes and reopens tickets, edits assignee, due date and column inline (`expectedVersion`), shows comments and, for people outside, follows a ticket. Anybody writes a ticket; "New to-do" and the to-do list appear only for people inside a group; the lead and management edit the columns of a group.
- **Settings → Working groups** (`/settings/working-groups`, needs `working_groups.read`): the tile appears only for people who can edit at least one group, which are those with `working_groups.manage` and the leads of a group. Leads see a tab for each group they lead and reach it with "Manage group" on the overview; management sees every group and can also create a group, rename it, choose the lead and delete it. Each tab edits the description, chat link and members, and names the machines and places. Those are assigned under Workshop › Machines.
- **Working groups → Projects & purchases** (`/working-groups/spending`, for members of a group, finance managers and `working_groups.manage`; the former `/working-groups/purchases` and `/working-groups/projects` lead here): tabs "All groups" (finance managers, management, and members with a project that has no group) and one per group (`?group=<id>`); a budget card whose Spent and Reserved columns filter the list, tiles for what waits, and one searchable list by stage with a detail panel (`?item=<id>`). A project opens to show its purchases and "Buy something for this project"; purchases without a project stand beside the projects. Every row shows the stage and, for whoever has to act, the next step as a button. **New request** is the one way to ask for money: write down the items, and when their sum reaches the project threshold they become the cost plan of a new project instead of purchases. Finance managers find "Book a cost" and "Rules and limits" in the menu beside it, and the collective order on All groups.
- **Project page** (`/working-groups/projects/:projectId`): "What happens next" with the one step that is due, the cost plan with offers and purchases, the forms for HTU, the advance, the awareness concept, About and History.
- **Working groups → Budget** (`/working-groups/budget`, finance managers only): the budget of the period, the tile "From HTU", the list of groups with their share and use, a panel to change a share, "Edit period" (with "Close this period") and "New budget period".
- The screens only hide what the person cannot do; the API enforces every rule above again.

## API

| Operation                  | Method and path                                       | Needs                              |
| -------------------------- | ----------------------------------------------------- | ---------------------------------- |
| `listWorkingGroups`        | `GET /working-groups`                                 | read                               |
| `createWorkingGroup`       | `POST /working-groups`                                | manage                             |
| `getWorkingGroup`          | `GET /working-groups/{groupId}`                       | read                               |
| `updateWorkingGroup`       | `PATCH /working-groups/{groupId}`                     | name: manage; rest: lead or manage |
| `deleteWorkingGroup`       | `DELETE /working-groups/{groupId}`                    | manage                             |
| `addWorkingGroupMember`    | `POST /working-groups/{groupId}/members`              | lead or manage                     |
| `removeWorkingGroupMember` | `DELETE /working-groups/{groupId}/members/{personId}` | lead or manage                     |
| `setWorkingGroupLead`      | `PUT /working-groups/{groupId}/lead`                  | manage                             |
| `addWorkingGroupPlace`     | `POST /working-groups/{groupId}/places`               | manage                             |
| `removeWorkingGroupPlace`  | `DELETE /working-groups/{groupId}/places/{placeId}`   | manage                             |
| `listWorkingGroupPeople`   | `GET /working-groups/people?search=`                  | manage or lead of any group        |

| `setWorkingGroupColumns` | `PUT /working-groups/{groupId}/columns` | lead or manage |
| `listWorkingGroupTickets` | `GET /working-group-tickets?groupId=&status=` | read |
| `createWorkingGroupTicket` | `POST /working-group-tickets` | read |
| `getWorkingGroupTicket` | `GET /working-group-tickets/{ticketId}` | read (internal comments: inside) |
| `updateWorkingGroupTicket` | `PATCH /working-group-tickets/{ticketId}` | inside |
| `planWorkingGroupTicket` | `POST /working-group-tickets/{ticketId}/plan` | inside |
| `closeWorkingGroupTicket` | `POST /working-group-tickets/{ticketId}/close` | inside |
| `reopenWorkingGroupTicket` | `POST /working-group-tickets/{ticketId}/reopen` | inside |
| `followWorkingGroupTicket` | `PUT /working-group-tickets/{ticketId}/follow` | read |
| `unfollowWorkingGroupTicket` | `DELETE /working-group-tickets/{ticketId}/follow` | read |
| `setWorkingGroupTicketLink` | `PUT /working-group-tickets/{ticketId}/link` | inside, and may see the target |
| `setWorkingGroupTodoLink` | `PUT /working-group-todos/{todoId}/link` | inside, and may see the target |
| `listWorkingGroupActivity` | `GET /working-groups/{groupId}/activity?limit=` | read (outside: ticket events only) |
| `addWorkingGroupTicketComment` | `POST /working-group-tickets/{ticketId}/comments` | read (internal: inside) |
| `listWorkingGroupTodos` | `GET /working-group-todos?groupId=` | inside (others: empty list) |
| `createWorkingGroupTodo` | `POST /working-group-todos` | inside |
| `getWorkingGroupTodo` | `GET /working-group-todos/{todoId}` | inside (others: 404) |
| `updateWorkingGroupTodo` | `PATCH /working-group-todos/{todoId}` | inside (others: 404) |
| `deleteWorkingGroupTodo` | `DELETE /working-group-todos/{todoId}` | inside (others: 404) |
| `markWorkingGroupTodoDone` | `POST /working-group-todos/{todoId}/done` | inside (others: 404) |
| `reopenWorkingGroupTodo` | `POST /working-group-todos/{todoId}/reopen` | inside (others: 404) |
| `addWorkingGroupTodoComment` | `POST /working-group-todos/{todoId}/comments` | inside (others: 404) |

| `listWorkingGroupNotes` | `GET /working-group-notes?groupId=` | read (group notes: inside) |
| `createWorkingGroupNote` | `POST /working-group-notes` | inside; makerspace note: manage |
| `deleteWorkingGroupNote` | `DELETE /working-group-notes/{noteId}` | author, group lead or manage |
| `setMachineCondition` | `PUT /machines/{machineId}/condition` | `machines.manage`, manage, or a member of the machine's group |
| `setMachineWorkingGroup` | `PUT /machines/{machineId}/working-group` | `machines.manage` or manage |
| `setWorkingGroupPlaceStatus` | `PUT /working-groups/{groupId}/places/{placeId}/status` | inside |
| `listWorkingGroupStatus` | `GET /working-group-status` | read |
| `listWorkingGroupBudgetPeriods` | `GET /working-group-budget-periods` | read (members of a group and finance managers; others: empty list) |
| `createWorkingGroupBudgetPeriod` | `POST /working-group-budget-periods` | finance manager |
| `updateWorkingGroupBudgetPeriod` | `PATCH /working-group-budget-periods/{periodId}` | finance manager (closed: 409) |
| `closeWorkingGroupBudgetPeriod` | `POST /working-group-budget-periods/{periodId}/close` | finance manager |
| `setWorkingGroupBudgetShare` | `PUT /working-group-budget-periods/{periodId}/shares/{groupId}` | finance manager |
| `getWorkingGroupBudget` | `GET /working-group-budget?periodId=` | member (own groups), finance manager (all groups and totals); others: 404 |
| `listWorkingGroupPurchases` | `GET /working-group-purchases?groupId=&periodId=&status=` | member (own groups), finance manager (all) |
| `createWorkingGroupPurchases` | `POST /working-group-purchases` | member of the group; for a project also its requester |
| `getWorkingGroupPurchase` | `GET /working-group-purchases/{purchaseId}` | member, finance manager; others: 404 |
| `updateWorkingGroupPurchase` | `PATCH /working-group-purchases/{purchaseId}` | requester, lead or finance manager while nothing was bought |
| `deleteWorkingGroupPurchase` | `DELETE /working-group-purchases/{purchaseId}` | requester or finance manager while nothing was bought |
| `approveWorkingGroupPurchase` | `POST /working-group-purchases/{purchaseId}/approve` | finance manager (wanted; not above the project threshold) |
| `returnWorkingGroupPurchase` | `POST /working-group-purchases/{purchaseId}/return` | finance manager (wanted; reason) |
| `declineWorkingGroupPurchase` | `POST /working-group-purchases/{purchaseId}/decline` | finance manager (wanted) |
| `arrivedWorkingGroupPurchase` | `POST /working-group-purchases/{purchaseId}/arrived` | member of the group or finance manager (ordered) |
| `refundedWorkingGroupPurchase` | `POST /working-group-purchases/{purchaseId}/refunded` | finance manager (bought, handed in without a form) |
| `downloadWorkingGroupPurchaseReceipt` | `GET /working-group-purchases/{purchaseId}/receipt` | member, finance manager |
| `uploadWorkingGroupPurchaseAttachment` | `PUT /working-group-purchases/{purchaseId}/attachment` | requester, lead or finance manager (not once approved) |
| `downloadWorkingGroupPurchaseAttachment` | `GET /working-group-purchases/{purchaseId}/attachment` | member, finance manager |
| `redactWorkingGroupPurchase` | `POST /working-group-purchases/{purchaseId}/redact` | finance manager (any status, also closed periods) |
| `listWorkingGroupPurchaseOrders` | `GET /working-group-purchase-orders` | finance manager |
| `createWorkingGroupPurchaseOrder` | `POST /working-group-purchase-orders` | finance manager |
| `getWorkingGroupPurchaseOrder` | `GET /working-group-purchase-orders/{orderId}` | finance manager |
| `arrivedWorkingGroupPurchaseOrder` | `POST /working-group-purchase-orders/{orderId}/arrived` | finance manager |
| `downloadWorkingGroupPurchaseOrderInvoice` | `GET /working-group-purchase-orders/{orderId}/invoice` | finance manager |
| `deleteWorkingGroupPurchaseOrderInvoice` | `DELETE /working-group-purchase-orders/{orderId}/invoice` | finance manager (also in a closed period) |
| `listWorkingGroupBookings` | `GET /working-group-bookings?groupId=&periodId=` | member (own groups), finance manager (all) |
| `createWorkingGroupBooking` | `POST /working-group-bookings` | finance manager |
| `deleteWorkingGroupBooking` | `DELETE /working-group-bookings/{bookingId}` | finance manager |
| `redactWorkingGroupBooking` | `POST /working-group-bookings/{bookingId}/redact` | finance manager (also in a closed period) |
| `getWorkingGroupFinanceRules` | `GET /working-group-finance-rules` | member of a group or finance manager |
| `setWorkingGroupFinanceRules` | `PUT /working-group-finance-rules` | finance manager |
| `createWorkingGroupProjectRequest` | `POST /working-group-project-requests` | finance manager |
| `updateWorkingGroupProjectRequest` | `PUT /working-group-project-requests/{requestId}` | finance manager |
| `deleteWorkingGroupProjectRequest` | `DELETE /working-group-project-requests/{requestId}` | finance manager |
| `listWorkingGroupProjects` | `GET /working-group-projects?groupId=&status=` | member (own groups), `working_groups.manage` and finance manager (all) |
| `createWorkingGroupProject` | `POST /working-group-projects` | member of the group; without a group: any member, finance manager, for an event also `events.manage` |
| `getWorkingGroupProject` | `GET /working-group-projects/{projectId}` | member, finance manager; others: 404 |
| `updateWorkingGroupProject` | `PATCH /working-group-projects/{projectId}` | lead or requester (draft, returned) |
| `deleteWorkingGroupProject` | `DELETE /working-group-projects/{projectId}` | lead, requester or finance manager while nothing was bought |
| `createWorkingGroupProjectItem` | `POST /working-group-projects/{projectId}/items` | lead or requester (draft, returned); finance manager |
| `reorderWorkingGroupProjectItems` | `PUT /working-group-projects/{projectId}/items/order` | as adding an item |
| `updateWorkingGroupProjectItem` | `PATCH /working-group-projects/{projectId}/items/{itemId}` | as adding an item |
| `deleteWorkingGroupProjectItem` | `DELETE /working-group-projects/{projectId}/items/{itemId}` | as adding an item |
| `createWorkingGroupProjectOffer` | `POST /working-group-projects/{projectId}/items/{itemId}/offers` | as adding an item |
| `setWorkingGroupProjectItemOffersWaiver` | `POST /working-group-projects/{projectId}/items/{itemId}/offers-waiver` | finance manager |
| `deleteWorkingGroupProjectOffer` | `DELETE /working-group-projects/{projectId}/offers/{offerId}` | as adding an item |
| `uploadWorkingGroupProjectOfferFile` | `PUT /working-group-projects/{projectId}/offers/{offerId}/file` | as adding an item |
| `downloadWorkingGroupProjectOfferFile` | `GET /working-group-projects/{projectId}/offers/{offerId}/file` | member, finance manager |
| `submitWorkingGroupProject` | `POST /working-group-projects/{projectId}/submit` | lead or requester (checklist complete) |
| `returnWorkingGroupProject` | `POST /working-group-projects/{projectId}/return` | finance manager (reason) |
| `declineWorkingGroupProject` | `POST /working-group-projects/{projectId}/decline` | finance manager (reason) |
| `approveWorkingGroupProject` | `POST /working-group-projects/{projectId}/approve` | finance manager |
| `recordWorkingGroupProjectWiRefDecision` | `POST /working-group-projects/{projectId}/wiref-decision` | finance manager (number, chosen offers) |
| `completeWorkingGroupProject` | `POST /working-group-projects/{projectId}/complete` | lead (everything settled) or finance manager (running) |
| `reopenWorkingGroupProject` | `POST /working-group-projects/{projectId}/reopen` | lead or requester (submitted, declined); finance manager (completed) |
| `stopWorkingGroupProject` | `POST /working-group-projects/{projectId}/stop` | lead or finance manager (at HTU, running) |
| `setWorkingGroupProjectBudget` | `PUT /working-group-projects/{projectId}/budget` | finance manager |
| `setWorkingGroupProjectEvent` | `PUT /working-group-projects/{projectId}/event` | `events.manage`, and requester, lead or finance manager |
| `createWorkingGroupProjectRequestForm` | `POST /working-group-projects/{projectId}/request-form` | finance manager |
| `requestWorkingGroupProjectAdvance` | `POST /working-group-projects/{projectId}/advance` | requester, lead or finance manager (running) |
| `returnWorkingGroupProjectAdvance` | `POST /working-group-projects/{projectId}/advance-returned` | finance manager |
| `uploadWorkingGroupProjectAwarenessConcept` | `PUT /working-group-projects/{projectId}/awareness-concept` | requester, lead or finance manager |
| `downloadWorkingGroupProjectAwarenessConcept` | `GET /working-group-projects/{projectId}/awareness-concept` | whoever sees the project |
| `deleteWorkingGroupProjectAwarenessConcept` | `DELETE /working-group-projects/{projectId}/awareness-concept` | requester, lead or finance manager |
| `createWorkingGroupInvoiceForm` | `POST /working-group-forms` | requester, lead or finance manager (collective: finance manager) |
| `getWorkingGroupForm` | `GET /working-group-forms/{formId}` | whoever sees the project or a purchase of it (IBAN: payee, creator, finance manager) |
| `updateWorkingGroupForm` | `PATCH /working-group-forms/{formId}` | creator, payee or finance manager (unsigned or sent back) |
| `deleteWorkingGroupForm` | `DELETE /working-group-forms/{formId}` | creator or finance manager (not while it is at HTU) |
| `downloadWorkingGroupFormPdf` | `GET /working-group-forms/{formId}/pdf` | whoever sees the form; with an account number: payee, creator, finance manager |
| `uploadWorkingGroupFormSigned` | `PUT /working-group-forms/{formId}/signed` | payee (first signature of an advance), else finance manager |
| `sendWorkingGroupForm` | `POST /working-group-forms/{formId}/send` | finance manager |
| `returnWorkingGroupForm` | `POST /working-group-forms/{formId}/returned` | finance manager |
| `declineWorkingGroupForm` | `POST /working-group-forms/{formId}/declined` | finance manager |
| `finishWorkingGroupForm` | `POST /working-group-forms/{formId}/done` | finance manager |
| `deleteWorkingGroupFormInvoice` | `DELETE /working-group-forms/{formId}/invoices/{invoiceId}` | as correcting the form |
| `uploadWorkingGroupFormInvoiceFile` | `PUT /working-group-forms/{formId}/invoices/{invoiceId}/file` | as correcting the form |
| `downloadWorkingGroupFormInvoiceFile` | `GET /working-group-forms/{formId}/invoices/{invoiceId}/file` | whoever sees the form |
| `listWorkingGroupFormTemplates` | `GET /working-group-form-templates` | finance manager |
| `uploadWorkingGroupFormTemplate` | `PUT /working-group-form-templates/{formKind}` | finance manager |
| `resetWorkingGroupFormTemplate` | `DELETE /working-group-form-templates/{formKind}` | finance manager |
| `downloadWorkingGroupFormTemplate` | `GET /working-group-form-templates/{formKind}` | finance manager |
| `getEventMoney` | `GET /events/{eventId}/money` | `events.read` |
| `setEventMoney` | `PUT /events/{eventId}/money` | `events.manage` |
| `convertWorkingGroupPurchaseToProject` | `POST /working-group-purchases/{purchaseId}/to-project` | lead of the group or requester of a wanted purchase |

All operations also need `working_groups.read`. The two picker lists return the minimum: people as id and display name (no e-mail, no matriculation number), machines with the group they already belong to.
