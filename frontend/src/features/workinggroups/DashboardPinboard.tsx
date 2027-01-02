import type { ReactNode } from 'react';
import { Button, IconButton, Link as CarbonLink } from '@carbon/react';
import { Add, ArrowRight, Calendar, Checkmark, Pin, Tools, TrashCan, WarningAltFilled } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type { EventParticipation, WorkingGroupNote } from '../../api/generated/models';
import { formatDate } from '../../app/dateTime';
import { useCurrentUser } from '../auth/auth';
import { hasAnyPermission, mayChangeThings } from '../auth/permissions';
import { rangeLabel } from '../events/format';
import { accentOf, freePlacesOf, nextStartOf } from '../events/home/model';
import { upcomingParticipationQueryOptions } from '../events/queries';
import { machineLogbookPaths } from '../machinelogbook/shared/paths';
import { currentItemName } from '../machinelogbook/shared/status';
import { useCan } from '../machinelogbook/shared/useCan';
import { isDue, type MachineItem } from '../machines/machineModel';
import { DueStatus, GroupedTable, MachineStatus, TwoLines } from '../machines/MachineParts';
import { useMachineItems, usePlans } from '../machines/queries';
import PinboardSkeleton from './PinboardSkeleton';
import { PinNoteDialog } from './PinNoteDialog';
import { WriteTicketDialog } from './TaskDialogs';
import { useDialogOpener } from './useDialogOpener';
import { useNoteRemoval } from './useNoteRemoval';
import {
  canManageWorkingGroups,
  workingGroupNotesOptions,
  workingGroupsOptions,
  workingGroupTicketsOptions,
  workingGroupTodosOptions,
} from './queries';
import { RowComments } from './RowComments';
import { backAround, taskLink } from './statusModel';
import {
  bucketOf,
  dueHint,
  isOpen,
  maintenanceTask,
  personName,
  plural,
  ticketTask,
  todayOn,
  isMakerspaceTodo,
  isOnScreens,
  todoTask,
  type Task,
} from './taskModel';
import './workinggroups.scss';
import '../dashboard/pinboard.scss';

/** One line of the pinboard. */
interface Line {
  id: string;
  kind: ReactNode;
  text: string;
  sub?: ReactNode;
  from?: string;
  when?: ReactNode;
  /** Where the line leads; notes lead nowhere. */
  to?: string;
  note?: WorkingGroupNote;
}

const Kind = ({ icon: Icon, children }: { icon: typeof Pin; children: string }) => (
  <span className="mc-status">
    <Icon aria-hidden="true" />
    {children}
  </span>
);

const NO_GROUP = 'No working group';
const WORST_FIRST = ['out_of_order', 'maintenance', 'check', 'limited'];

function machineLine(item: MachineItem): Line {
  const until = backAround(item.condition.until);
  return {
    id: item.id,
    kind: <MachineStatus item={item} />,
    text: item.name,
    sub: item.state === 'check' && item.current ? currentItemName(item.current) : item.condition.note,
    from: item.group?.name ?? NO_GROUP,
    when: until && `${until.charAt(0).toUpperCase()}${until.slice(1)}`,
    to:
      item.kind === 'machine'
        ? machineLogbookPaths.machine(item.id)
        : `${machineLogbookPaths.machines()}?machine=${item.id}`,
  };
}

function taskLine(task: Task, today: string): Line {
  const about = task.plan?.machineName ?? task.ticket?.machineName ?? task.ticket?.placeName;
  return {
    id: task.key,
    kind: task.plan ? (
      <Kind icon={Tools}>Maintenance</Kind>
    ) : task.ticket ? (
      <Kind icon={WarningAltFilled}>Ticket</Kind>
    ) : (
      <Kind icon={Checkmark}>To-do</Kind>
    ),
    text: task.title,
    sub:
      about || task.commentCount > 0 ? (
        <>
          {about}
          {task.commentCount > 0 && <RowComments task={task} />}
        </>
      ) : undefined,
    from: isMakerspaceTodo(task) ? 'Makerspace' : (task.groupName ?? NO_GROUP),
    when: task.plan ? <DueStatus plan={task.plan} /> : (dueHint(task, today)?.text ?? ''),
    to: taskLink(task),
  };
}

function eventLine(event: EventParticipation, now: number): Line[] {
  const next = event.eventPinned ? nextStartOf(event, now) : null;
  if (!next) return [];
  const free = freePlacesOf(event, now);
  return [
    {
      id: `event:${event.eventId}`,
      kind: <Kind icon={Calendar}>Event</Kind>,
      text: event.eventName,
      sub: (
        <>
          <i
            className="db-pb__dot"
            style={{ background: accentOf(event.eventId, event.eventColor) }}
            aria-hidden="true"
          />
          {[event.location, free > 0 && `${plural(free, 'place')} free`].filter(Boolean).join(', ')}
        </>
      ),
      from: 'Events',
      when: rangeLabel({ rangeStartsAt: next.startsAt, rangeEndsAt: next.endsAt }),
      to: `/events/${event.eventId}`,
    },
  ];
}

/** To-dos of the whole makerspace on the pinboard; the rest is a click away. */
const GENERAL_SHOWN = 5;

/**
 * The pinboard of the dashboard: what waits for you and for the whole team, the machines and places something is wrong
 * with, and what is pinned. It only shows; every line leads to where it is dealt with. It loads lazily.
 */
export default function DashboardPinboard() {
  const currentUser = useCurrentUser();
  const can = useCan();
  const navigate = useNavigate();
  const manage = canManageWorkingGroups(currentUser);
  const groups = useQuery(workingGroupsOptions);
  const machines = useMachineItems();
  const plans = usePlans();
  const notes = useQuery(workingGroupNotesOptions());
  const tickets = useQuery(workingGroupTicketsOptions);
  const todos = useQuery(workingGroupTodosOptions);
  // The upcoming list carries only events the person may see.
  const readsEvents = hasAnyPermission(currentUser, [
    'events.read',
    'events.manage',
    'events.staffing.manage',
    'events.assign',
  ]);
  const upcoming = useQuery({ ...upcomingParticipationQueryOptions(), enabled: readsEvents });
  const pin = useDialogOpener();
  const write = useDialogOpener();
  const removal = useNoteRemoval();

  if (groups.isPending || machines.status === 'pending' || notes.isPending) return <PinboardSkeleton />;
  if (!groups.data || machines.status === 'error' || !notes.data) return null;
  const { now } = machines;
  const today = todayOn();
  const items = machines.items.filter((item) => item.state !== 'retired');
  const events = (upcoming.data?.items ?? []).flatMap((event) => eventLine(event, now));

  const yours = [
    ...(tickets.data?.items ?? []).map(ticketTask),
    ...(todos.data?.items ?? []).map(todoTask),
    ...plans.filter(isDue).map((plan) => maintenanceTask(plan, today)),
  ]
    .filter((task) => isOpen(task) && task.assignee?.personId === currentUser.person.id)
    .filter((task) => task.plan || ['overdue', 'week'].includes(bucketOf(task, today)))
    .sort((a, b) => (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999'));
  const mine = new Set(yours.map((task) => task.key));
  const general = (todos.data?.items ?? [])
    .map(todoTask)
    .filter((task) => isMakerspaceTodo(task) && isOpen(task) && isOnScreens(task, today) && !mine.has(task.key))
    .sort((a, b) => (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999'));
  if (items.length + notes.data.items.length + events.length + general.length === 0) return null;
  const wrong = items
    .filter((item) => WORST_FIRST.includes(item.state))
    .sort((a, b) => WORST_FIRST.indexOf(a.state) - WORST_FIRST.indexOf(b.state) || a.name.localeCompare(b.name));
  const pinned = [...notes.data.items]
    .sort((a, b) => Number(Boolean(a.groupId)) - Number(Boolean(b.groupId)) || b.createdAt.localeCompare(a.createdAt))
    .map((note): Line => ({
      id: note.id,
      kind: <Kind icon={Pin}>{note.groupId && !note.public ? 'Group note' : 'Note'}</Kind>,
      text: note.text,
      sub: note.groupName,
      from: personName(note.author),
      when: formatDate(note.createdAt),
      note,
    }));
  const count = (state: MachineItem['state']) =>
    items.filter((item) => item.kind === 'machine' && item.state === state).length;

  return (
    <>
      <section className="db-pb mc-list" aria-labelledby="db-pb-title">
        <header className="db-pb__head">
          <h2 id="db-pb-title" className="wg-card__title">
            Pinboard
          </h2>
          <div className="db-pb__actions">
            <Button as={Link} to="/working-groups/tasks?group=all" kind="ghost">
              All tickets
            </Button>
            {groups.data.items.length > 0 && mayChangeThings(currentUser) && (
              <Button kind="tertiary" onClick={() => write.open(true)}>
                Write a ticket
              </Button>
            )}
            {manage && (
              <Button renderIcon={Add} onClick={() => pin.open(true)}>
                Pin a note
              </Button>
            )}
          </div>
        </header>
        <div id={removal.frameId} tabIndex={-1} className="wg-focus">
          <GroupedTable<Line>
            label="Pinboard"
            size="lg"
            empty="Everything is working and nothing is pinned."
            groups={[
              { title: 'For you', rows: yours.map((task) => taskLine(task, today)) },
              {
                title: 'To do in the makerspace',
                rows: general.slice(0, GENERAL_SHOWN).map((task) => taskLine(task, today)),
              },
              { title: 'Machines that need attention', rows: wrong.map(machineLine) },
              { title: 'Pinned', rows: [...events, ...pinned] },
            ]}
            columns={[
              { header: 'Kind', className: 'mc-c-status', cell: (line) => line.kind },
              {
                header: 'Message',
                className: 'mc-c-name',
                cell: (line) => (
                  <TwoLines sub={line.sub}>
                    {line.to ? (
                      <CarbonLink as={Link} to={line.to}>
                        {line.text}
                      </CarbonLink>
                    ) : (
                      line.text
                    )}
                  </TwoLines>
                ),
              },
              { header: 'From', className: 'db-pb__from', cell: (line) => line.from },
              { header: 'When', className: 'db-pb__when', cell: (line) => line.when },
              {
                header: 'Action',
                hiddenHeader: true,
                className: 'db-pb__action',
                cell: ({ note, text, to }) =>
                  note ? (
                    note.canDelete && (
                      <IconButton
                        kind="ghost"
                        size="sm"
                        label="Remove note"
                        align="left"
                        disabled={removal.pending}
                        onClick={() => removal.request(note)}
                      >
                        <TrashCan />
                      </IconButton>
                    )
                  ) : (
                    <IconButton
                      kind="ghost"
                      size="sm"
                      label="Open"
                      aria-label={`Open ${text}`}
                      align="left"
                      onClick={() => to && void navigate(to)}
                    >
                      <ArrowRight />
                    </IconButton>
                  ),
              },
            ]}
          />
        </div>
        {can('machines.read') && items.length > 0 && (
          <footer className="db-pb__foot">
            <span>
              {plural(count('free'), 'machine is', 'machines are')} free, {count('running')} in use
            </span>
            <Button as={Link} to={machineLogbookPaths.machines()} kind="ghost" size="sm" renderIcon={ArrowRight}>
              All machines
            </Button>
          </footer>
        )}
      </section>
      {pin.value && <PinNoteDialog onClose={pin.close} />}
      {write.value && <WriteTicketDialog groups={groups.data.items} initialGroupId="" onClose={write.close} />}
      {removal.dialog}
    </>
  );
}
