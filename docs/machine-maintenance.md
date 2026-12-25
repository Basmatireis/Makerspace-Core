# Machine maintenance

What a machine needs regularly, what was done to it and how many hours it has run belong to the machine (migration 00189), not to a working group. People work with it under Workshop › Machines, on the Maintenance tab of the list for all machines and on the Maintenance tab of a machine.

## Who may do what

A person may **change** the maintenance of a machine with `machines.manage`, with `working_groups.manage`, or with `working_groups.read` as a member of the working group that looks after the machine. The same people log repairs and enter hours.

Reading the plans needs `machines.read` (every machine) or `working_groups.read` (the machines of one's own groups, without the figures of the machine's use). Names of people, notes and reported problems are only included with `working_groups.read` or for a plan the person may change. Hours and history need `machines.read`.

## Plans

A plan (`/machine-maintenance`) belongs to one machine and has

- a **task** (up to 160 characters) and optional **steps** to tick off (up to 50),
- at least one interval: every so many **days**, **operating hours** or **runs**; whichever comes first makes it due,
- optionally who does it (a member of the group; nobody means whoever has time), how long it takes and what is needed,
- **aheadDays** (7 by default): how early a plan counts as due soon. Plans that are due or due soon stand among the to-dos of the working group,
- **blocksUse**: the machine is out of use while somebody works on it.

Creating a plan for several machines (`machineIds`) makes one plan for each of them.

`due` says when: `state` is `late`, `soon` or `later`, `by` the interval that comes first, `used` and `limit` how far it is. For hours and runs `days` is an estimate from the pace so far, left out without `machines.read`. It is worked out on reading, no job runs for it.

**Working on it.** `start` notes who began. A plan with `blocksUse` also sets the status of the machine to `maintenance` and remembers the status from before; `done` and `stop` bring it back, unless somebody changed the status in between. A problem with limits reported meanwhile is kept: the machine comes back as `limited`. Only one such work can run on a machine at a time (409 `machine_maintenance_running`). `done` writes a record, and every interval counts from then on.

## Hours

`GET /machines/{machineId}/hours` returns the last **reading** plus the hours of the runs since. Without a reading it is the sum of the runs the application knows. `POST` enters what the machine's own counter says. The difference to what the application had counted also counts towards the plans that are due by hours.

Runs count like this: replaced and deleted runs and cancelled manual runs never count; a running recorded run counts up to now, but at most 15 minutes past the printer's last report, so a lost connector adds no hours; a run that began before the counting counts from then on.

## History

`GET /machines/{machineId}/history` puts together status changes with note and person, maintenance and repairs, hour readings, reported problems and printer errors, newest first and at most 500, and the status periods of the last 90 days. `POST /machines/{machineId}/repairs` logs something that was done without a plan.

Entries of kind `note` are the comments of former to-dos and stay visible only to people who may change the maintenance of the machine. `DELETE /machines/{machineId}/history/{entryId}` (`machines.manage` or `working_groups.manage`) removes a text that should not be there: a record for good, a status change only loses its note. Deleting a ticket also removes its subject where it had become the reason of a status.

Records stay when a plan is deleted and go with the machine. When a person is deleted, their records stay without the name. The person references are part of the privacy catalog, the people merge and the staging anonymizer.

## Former to-dos

Migration 00189 turns the open to-dos of a working group that repeat and name a machine into plans, with interval, assignee, date and what was counted so far. The done ones become records of the machine, their comments become notes. An assignee who is not in the group of the machine is cleared. The link of such a to-do to a purchase or project ends, and so does the estimated due date of one that repeats only by hours or runs. To-dos without a machine, and those that do not repeat, stay as they are. `repeatEveryRunHours`, `repeatEveryRuns` and `usage` are gone from to-dos. Rolling the migration back loses steps, records and readings.
