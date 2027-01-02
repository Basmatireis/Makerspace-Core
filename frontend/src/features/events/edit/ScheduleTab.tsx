import { Add, CheckboxChecked, Edit, UserMultiple } from '@carbon/icons-react';
import {
  Button,
  Checkbox,
  ContentSwitcher,
  IconButton,
  OverflowMenu,
  OverflowMenuItem,
  Switch,
  Tag,
} from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  deleteEventSession,
  deleteEventShift,
  updateEventSession,
  updateEventShift,
} from '../../../api/generated/events/events';
import type {
  Event,
  EventAttendance,
  EventParticipationShift,
  EventSession,
  EventShift,
  EventShiftStatus,
} from '../../../api/generated/models';
import { LoadingSkeleton } from '../../../app/LoadingSkeleton';
import { PanelFrame } from '../../../app/components/PanelFrame';
import { PANEL_DOCK_QUERY, useMediaQuery } from '../../../app/components/useMediaQuery';
import { dateInAppTimeZone } from '../../../app/dateTime';
import { EmptyState, ErrorState } from '../../../app/PageState';
import { dateOf, longDate, relativeDay } from '../../opendays/model/dates';
import { fmtRange } from '../format';
import { AttendButton } from '../components/AttendButton';
import { AttendeesDialog } from '../dialogs/AttendeesDialog';
import { ConfirmDialog } from '../dialogs/ConfirmDialog';
import { RegistrationDialog, type RegistrationTarget } from '../dialogs/RegistrationDialog';
import { SessionDialog } from '../dialogs/SessionDialog';
import { ShiftDialog } from '../dialogs/ShiftDialog';
import { eventMutationMessage } from '../errors';
import { AttendDots, DateBlock, PlaceDots, RowAction } from '../home/parts';
import { isMine, type ShiftRef } from '../home/model';
import { RegistrationPanel } from '../home/RegistrationPanel';
import { ShiftPanel } from '../home/ShiftPanel';
import { closedNotice, isClosed } from '../logic';
import {
  eventAttendanceQueryOptions,
  eventParticipationQueryOptions,
  eventSessionsQueryOptions,
  eventShiftsQueryOptions,
  invalidateEvents,
} from '../queries';
import { sessionBody, shiftBody } from '../requestBodies';
import { BulkPanel } from './BulkPanel';
import { SessionPanel } from './SessionPanel';
import { scheduleShifts } from './scheduleModel';

type Dialog =
  | { kind: 'add'; what: 'session' | 'shift' }
  | { kind: 'session'; session: EventSession }
  | { kind: 'shift'; shift?: EventShift; session?: EventSession; template?: EventShift }
  | { kind: 'cancel-session' | 'delete-session'; session: EventSession }
  | { kind: 'cancel-shift' | 'delete-shift'; shift: EventShift }
  | { kind: 'registration'; target: RegistrationTarget }
  | { kind: 'attendees'; target: RegistrationTarget };

export type Selection = { checked: ReadonlySet<string>; toggle: (key: string) => void };

const NEXT_STATUS: Record<EventShiftStatus, { label: string; to: EventShiftStatus }[]> = {
  draft: [{ label: 'Open for signup', to: 'open' }],
  open: [
    { label: 'Close signup', to: 'closed' },
    { label: 'Back to draft', to: 'draft' },
  ],
  closed: [{ label: 'Reopen signup', to: 'open' }],
  cancelled: [{ label: 'Restore as draft', to: 'draft' }],
};
const SHIFT_STATUS_TAG: Partial<Record<EventShiftStatus, { label: string; type: 'gray' | 'red' | 'cool-gray' }>> = {
  draft: { label: 'Draft', type: 'gray' },
  closed: { label: 'Signup closed', type: 'cool-gray' },
  cancelled: { label: 'Cancelled', type: 'red' },
};

/** The selection key of the whole-event registration in the detail panel. */
const EVENT_WIDE = 'event';

const sameTarget = (attendance: EventAttendance, target: { sessionId?: string; shiftId?: string }) =>
  (attendance.sessionId ?? undefined) === target.sessionId && (attendance.shiftId ?? undefined) === target.shiftId;

/**
 * One schedule for helpers and organizers, in the Open Days list style grouped by day: programme items head the
 * shifts linked to them, every free place has its own Join button, and registrations show their attendees like a
 * position. Organizers add and edit from here; Select changes several items at once.
 */
export function ScheduleTab({
  event,
  canSessions,
  canShifts,
  canAssign,
  canAttendees,
  canSignup,
  focusAttendance = null,
}: {
  event: Event;
  canSessions: boolean;
  canShifts: boolean;
  canAssign: boolean;
  /** May add and remove attendees (staffing or assign). */
  canAttendees: boolean;
  canSignup: boolean;
  /** A registration a link points to: its details open beside the schedule where the panel is docked. */
  focusAttendance?: string | null;
}) {
  const client = useQueryClient();
  const organizer = canSessions || canShifts;
  const participation = useQuery(eventParticipationQueryOptions(event.id));
  const sessionsQuery = useQuery({ ...eventSessionsQueryOptions(event.id), enabled: organizer });
  const shiftsQuery = useQuery({ ...eventShiftsQueryOptions(event.id), enabled: organizer });
  const attendanceQuery = useQuery(eventAttendanceQueryOptions(event.id));
  const attendances = attendanceQuery.data?.items ?? [];
  const attendanceOf = (target: { sessionId?: string; shiftId?: string }) =>
    attendances.find((item) => sameTarget(item, target));
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // A programme item shown in the detail panel; a shift and a programme item are never selected together.
  const [selectedSession, setSelectedSession] = useState<string | null>(null);
  // Select mode, like Select on Open Days: tick programme items and shifts, then change them together.
  const [selecting, setSelecting] = useState(false);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  // Without the docked panel the change form is a sheet over the list, so it opens only on request.
  const docked = useMediaQuery(PANEL_DOCK_QUERY);
  const [bulkSheet, setBulkSheet] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);
  const toggle = (key: string) =>
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const selection: Selection | undefined = selecting ? { checked, toggle } : undefined;
  const endSelect = () => {
    setSelecting(false);
    setChecked(new Set());
    setBulkSheet(false);
  };

  const closed = isClosed(event.status);
  const editable = organizer && !closed;
  // Invitations go out for confirmed events only; drafts are not visible to the invited people yet.
  const canInvite = organizer && event.status === 'confirmed';
  const sessions = organizer ? (sessionsQuery.data?.items ?? []) : (participation.data?.sessions ?? []);
  const fullShifts = shiftsQuery.data?.items ?? [];
  const shifts = scheduleShifts(participation.data, organizer ? shiftsQuery.data?.items : undefined);
  const close = () => setDialog(null);
  const run = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: async () => {
      await invalidateEvents(client);
      close();
    },
  });
  const failure = run.isError ? eventMutationMessage(run.error) : undefined;
  const setShiftStatus = (shift: EventShift, status: EventShiftStatus) =>
    run.mutate(() => updateEventShift(event.id, shift.id, shiftBody(shift, { status })));
  // Selected shifts whose signup a status button changes: draft and closed ones open, open ones close.
  const checkedShifts = fullShifts.filter((shift) => checked.has(`shift:${shift.id}`));
  const toOpen = checkedShifts.filter((shift) => shift.status === 'draft' || shift.status === 'closed');
  const toClose = checkedShifts.filter((shift) => shift.status === 'open');
  const setStatusOf = (targets: EventShift[], status: EventShiftStatus) =>
    run.mutate(async () => {
      for (const shift of targets) await updateEventShift(event.id, shift.id, shiftBody(shift, { status }));
    });
  const setSession = (session: EventSession, patch: Parameters<typeof sessionBody>[1]) =>
    run.mutate(() => updateEventSession(event.id, session.id, sessionBody(session, patch)));

  const pending = participation.isPending || (organizer && (sessionsQuery.isPending || shiftsQuery.isPending));
  const failed = participation.isError || (organizer && (sessionsQuery.isError || shiftsQuery.isError));
  const selectedShift = shifts.find((shift) => shift.id === selected) ?? null;
  const selectedRef: ShiftRef | null =
    selectedShift && participation.data ? { event: participation.data, shift: selectedShift } : null;
  const fullOf = (id: string) => fullShifts.find((shift) => shift.id === id);
  const focusSession = sessions.find((session) => session.id === selectedSession) ?? null;
  const eventWide = attendanceOf({});
  const focusEventWide = selectedSession === EVENT_WIDE;
  const editRegistration = editable && canSessions;
  const linked = attendances.find((item) => item.id === focusAttendance);
  if (linked && docked && !editRegistration && focused !== linked.id) {
    // Once per link, so the reader can close the details again. Organizers would get the registration's settings there,
    // which only distract from the question.
    setFocused(linked.id);
    setSelected(linked.shiftId ?? null);
    setSelectedSession(linked.shiftId ? null : (linked.sessionId ?? EVENT_WIDE));
  }
  const selectEventWide = () => {
    endSelect();
    setSelected(null);
    setSelectedSession(EVENT_WIDE);
  };

  const registrationTarget = (target: RegistrationTarget) => setDialog({ kind: 'registration', target });
  const attendeesTarget = (target: RegistrationTarget) => setDialog({ kind: 'attendees', target });

  const shiftMenu = (shift: EventShift) =>
    editable && (
      <OverflowMenu flipped size="sm" iconDescription={`Actions for shift ${shift.name}`}>
        {canShifts && <OverflowMenuItem itemText="Edit" onClick={() => setDialog({ kind: 'shift', shift })} />}
        {canSessions && (
          <OverflowMenuItem
            itemText={attendanceOf({ shiftId: shift.id }) ? 'Attendee registration' : 'Take attendee registrations'}
            onClick={() => registrationTarget({ shiftId: shift.id, name: shift.name })}
          />
        )}
        {canShifts && (
          <OverflowMenuItem itemText="Use as template" onClick={() => setDialog({ kind: 'shift', template: shift })} />
        )}
        {canShifts &&
          NEXT_STATUS[shift.status].map((next) => (
            <OverflowMenuItem key={next.to} itemText={next.label} onClick={() => setShiftStatus(shift, next.to)} />
          ))}
        {canShifts && shift.status !== 'cancelled' && (
          <OverflowMenuItem itemText="Cancel shift" onClick={() => setDialog({ kind: 'cancel-shift', shift })} />
        )}
        {canShifts && (
          <OverflowMenuItem
            itemText="Delete"
            isDelete
            hasDivider
            onClick={() => setDialog({ kind: 'delete-shift', shift })}
          />
        )}
      </OverflowMenu>
    );

  const sessionMenu = (session: EventSession) =>
    editable &&
    canSessions && (
      <OverflowMenu flipped size="sm" iconDescription={`Actions for ${session.name || 'programme item'}`}>
        {canShifts && <OverflowMenuItem itemText="Add shift" onClick={() => setDialog({ kind: 'shift', session })} />}
        <OverflowMenuItem
          itemText={session.isPublic ? 'Hide from public page' : 'Show on public page'}
          onClick={() => setSession(session, { isPublic: !session.isPublic })}
        />
        <OverflowMenuItem
          itemText={session.status === 'cancelled' ? 'Restore' : 'Cancel'}
          onClick={() =>
            session.status === 'cancelled'
              ? setSession(session, { status: 'scheduled' })
              : setDialog({ kind: 'cancel-session', session })
          }
        />
        <OverflowMenuItem
          itemText="Delete"
          isDelete
          hasDivider
          onClick={() => setDialog({ kind: 'delete-session', session })}
        />
      </OverflowMenu>
    );

  const addSwitcher = (what: 'session' | 'shift') => (
    <ContentSwitcher
      size="md"
      selectedIndex={what === 'session' ? 0 : 1}
      onChange={({ name }) => setDialog({ kind: 'add', what: name as 'session' | 'shift' })}
    >
      <Switch name="session" text="Programme item" disabled={!canSessions} />
      <Switch name="shift" text="Shift" disabled={!canShifts} />
    </ContentSwitcher>
  );

  return (
    <div className="od-split">
      <div className="od-main">
        {closed && <p className="ev-secondary evl-closed-note">{closedNotice(event.status)}</p>}
        {editable && (
          <div className="evl-toolbar" role="toolbar" aria-label="Schedule toolbar">
            <div className="evl-toolbar__start">
              <Button
                kind="ghost"
                size="lg"
                aria-pressed={selecting}
                renderIcon={selecting ? undefined : CheckboxChecked}
                onClick={() => {
                  if (selecting) endSelect();
                  else {
                    setSelecting(true);
                    setSelected(null);
                    setSelectedSession(null);
                  }
                }}
              >
                {selecting ? 'Done' : 'Select'}
              </Button>
              {selecting && (
                <span className="evl-toolbar__note">
                  {checked.size ? `${checked.size} selected` : 'Pick programme items and shifts'}
                </span>
              )}
            </div>
            {selecting && canShifts && (
              <>
                <Button
                  kind="ghost"
                  size="lg"
                  disabled={!toOpen.length || run.isPending}
                  onClick={() => setStatusOf(toOpen, 'open')}
                >
                  {toOpen.length ? `Open signup (${toOpen.length})` : 'Open signup'}
                </Button>
                <Button
                  kind="ghost"
                  size="lg"
                  disabled={!toClose.length || run.isPending}
                  onClick={() => setStatusOf(toClose, 'closed')}
                >
                  {toClose.length ? `Close signup (${toClose.length})` : 'Close signup'}
                </Button>
              </>
            )}
            {selecting && !docked && (
              <Button kind="secondary" size="lg" disabled={!checked.size} onClick={() => setBulkSheet(true)}>
                Edit selected
              </Button>
            )}
            {canSessions && (
              <Button
                kind="ghost"
                size="lg"
                renderIcon={UserMultiple}
                aria-pressed={focusEventWide}
                onClick={() => (focusEventWide ? setSelectedSession(null) : selectEventWide())}
              >
                Registration
              </Button>
            )}
            <Button
              kind="primary"
              size="lg"
              renderIcon={Add}
              onClick={() => {
                endSelect();
                setDialog({ kind: 'add', what: canSessions ? 'session' : 'shift' });
              }}
            >
              Add
            </Button>
          </div>
        )}
        {failure && !dialog && <p className="ev-error">{failure}</p>}
        {eventWide && (
          // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the bar holds its own button; Enter and Space open it, like the click
          <div
            className={`evl-event-attend${focusEventWide ? ' is-selected' : ''}`}
            role="group"
            aria-label="Attendees of the whole event"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard entry to the bar's click action
            tabIndex={0}
            onClick={selectEventWide}
            onKeyDown={(press) => {
              if (press.target === press.currentTarget && (press.key === 'Enter' || press.key === ' ')) {
                press.preventDefault();
                selectEventWide();
              }
            }}
          >
            <span className="evl-what">
              <strong>Attendees of the whole event</strong>
            </span>
            <span className="od-col">
              <AttendDots attendance={eventWide} />
            </span>
            <span className="od-act" onClick={(click) => click.stopPropagation()} role="presentation">
              <AttendButton eventId={event.id} attendance={eventWide} canSignup={canSignup} disabled={closed} />
            </span>
          </div>
        )}
        {pending && <LoadingSkeleton kind="table" label="Loading schedule" />}
        {failed && (
          <ErrorState
            title="Unable to load the schedule"
            message="Check the connection and try again."
            onRetry={() => {
              void participation.refetch();
              if (organizer) {
                void sessionsQuery.refetch();
                void shiftsQuery.refetch();
              }
            }}
          />
        )}
        {!pending && !failed && sessions.length + shifts.length === 0 && (
          <EmptyState
            title="Nothing planned yet"
            description={
              editable
                ? 'Add programme items for visitors and shifts for helpers.'
                : 'The programme has not been published yet.'
            }
          />
        )}
        {!pending && !failed && participation.data && sessions.length + shifts.length > 0 && (
          <ScheduleList
            refEvent={participation.data}
            sessions={sessions}
            shifts={shifts}
            selectedId={selected}
            onSelect={(id) => {
              setSelectedSession(null);
              setSelected(id);
            }}
            selection={selection}
            attendanceOf={attendanceOf}
            onAttendees={attendeesTarget}
            canSignup={canSignup}
            closed={closed}
            renderSession={(session, showDate) => (
              <SessionRow
                session={session}
                showDate={showDate}
                attendance={attendanceOf({ sessionId: session.id })}
                selection={selection}
                eventId={event.id}
                canSignup={canSignup}
                closed={closed}
                selected={selectedSession === session.id}
                onSelect={() => {
                  setSelected(null);
                  setSelectedSession(session.id);
                }}
              />
            )}
          />
        )}
      </div>
      <PanelFrame
        label={
          selecting
            ? 'Change selected'
            : focusEventWide
              ? 'Registration details'
              : focusSession
                ? 'Programme item details'
                : 'Shift details'
        }
        open={selecting ? docked || bulkSheet : Boolean(selectedRef || focusSession || focusEventWide)}
        onClose={() => {
          if (selecting) setBulkSheet(false);
          else {
            setSelected(null);
            setSelectedSession(null);
          }
        }}
        placeholder={
          <div className="evl-panel-text">
            {event.internalDescription && <p>{event.internalDescription}</p>}
            <p className="ev-secondary">Select an item to view details</p>
          </div>
        }
      >
        {selecting ? (
          <BulkPanel
            event={event}
            sessions={sessionsQuery.data?.items ?? []}
            shifts={fullShifts}
            checked={checked}
            onUnselect={toggle}
            onSelectAll={() =>
              setChecked(
                new Set([
                  ...sessions.map((session) => `session:${session.id}`),
                  ...shifts.map((shift) => `shift:${shift.id}`),
                ]),
              )
            }
            onClear={() => setChecked(new Set())}
            onDone={endSelect}
          />
        ) : focusEventWide ? (
          <RegistrationPanel
            eventId={event.id}
            title="Attendees of the whole event"
            meta={event.name}
            target={{ name: event.name }}
            attendance={eventWide}
            canSignup={canSignup}
            closed={closed}
            editRegistration={editRegistration}
            onAttendees={
              eventWide && (canAttendees || organizer) ? () => attendeesTarget({ name: event.name }) : undefined
            }
            inviteLabel={canInvite ? event.name : undefined}
            onClose={() => setSelectedSession(null)}
          />
        ) : focusSession ? (
          <SessionPanel
            eventId={event.id}
            session={focusSession}
            shifts={shifts.filter((shift) => shift.sessionId === focusSession.id)}
            attendance={attendanceOf({ sessionId: focusSession.id })}
            canSignup={canSignup}
            closed={closed}
            onAttendees={
              canAttendees || organizer
                ? () => attendeesTarget({ sessionId: focusSession.id, name: focusSession.name || 'Programme item' })
                : undefined
            }
            inviteLabel={canInvite ? `${event.name} · ${focusSession.name || 'Programme item'}` : undefined}
            editRegistration={editRegistration}
            onEdit={editable && canSessions ? () => setDialog({ kind: 'session', session: focusSession }) : undefined}
            menu={sessionMenu(focusSession)}
            onSelectShift={(id) => {
              setSelectedSession(null);
              setSelected(id);
            }}
            onClose={() => setSelectedSession(null)}
          />
        ) : (
          selectedRef &&
          participation.data && (
            <ShiftPanel
              refOf={selectedRef}
              events={[participation.data]}
              canAssign={canAssign && !closed}
              onClose={() => setSelected(null)}
              actions={
                editable && canShifts && fullOf(selectedRef.shift.id) ? (
                  <IconButton
                    kind="ghost"
                    size="sm"
                    label="Edit shift"
                    onClick={() => setDialog({ kind: 'shift', shift: fullOf(selectedRef.shift.id) })}
                  >
                    <Edit />
                  </IconButton>
                ) : undefined
              }
              menu={fullOf(selectedRef.shift.id) ? shiftMenu(fullOf(selectedRef.shift.id)!) : undefined}
            />
          )
        )}
      </PanelFrame>

      {dialog?.kind === 'add' && dialog.what === 'session' && (
        <SessionDialog
          event={event}
          lastDate={sessions.length ? dateInAppTimeZone(sessions[sessions.length - 1].startsAt) : undefined}
          switcher={canShifts ? addSwitcher('session') : undefined}
          onClose={close}
        />
      )}
      {dialog?.kind === 'add' && dialog.what === 'shift' && (
        <ShiftDialog
          event={event}
          sessions={sessionsQuery.data?.items ?? []}
          switcher={canSessions ? addSwitcher('shift') : undefined}
          templates={fullShifts}
          onClose={close}
        />
      )}
      {dialog?.kind === 'session' && <SessionDialog event={event} session={dialog.session} onClose={close} />}
      {dialog?.kind === 'shift' && (
        <ShiftDialog
          event={event}
          shift={dialog.shift}
          session={dialog.session}
          template={dialog.template}
          templates={dialog.shift ? undefined : fullShifts}
          sessions={sessionsQuery.data?.items ?? []}
          onClose={close}
        />
      )}
      {dialog?.kind === 'registration' && (
        <RegistrationDialog
          event={event}
          target={dialog.target}
          attendance={attendanceOf(dialog.target)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'attendees' &&
        (() => {
          const attendance = attendanceOf(dialog.target);
          return attendance ? (
            <AttendeesDialog
              event={event}
              name={dialog.target.name}
              attendance={attendance}
              canManage={canAttendees && !closed}
              onClose={close}
            />
          ) : null;
        })()}
      {dialog?.kind === 'cancel-session' && (
        <ConfirmDialog
          heading="Cancel programme item"
          label={event.name}
          confirmText="Cancel programme item"
          danger
          pending={run.isPending}
          error={failure}
          onClose={close}
          onConfirm={() => setSession(dialog.session, { status: 'cancelled' })}
        >
          <p>
            &ldquo;{dialog.session.name || 'Programme item'}&rdquo; stays in the schedule as cancelled. Helper signup
            for its linked shifts closes. You can restore it later.
          </p>
        </ConfirmDialog>
      )}
      {dialog?.kind === 'delete-session' && (
        <ConfirmDialog
          heading="Delete programme item"
          label={event.name}
          confirmText="Delete programme item"
          fate="permanent"
          danger
          pending={run.isPending}
          error={failure}
          onClose={close}
          onConfirm={() =>
            run.mutate(() =>
              deleteEventSession(event.id, dialog.session.id, { expectedVersion: dialog.session.version }),
            )
          }
        >
          <p>
            &ldquo;{dialog.session.name || 'Programme item'}&rdquo; is removed. Its shifts are kept and stand on their
            own in the schedule.
          </p>
        </ConfirmDialog>
      )}
      {dialog?.kind === 'cancel-shift' && (
        <ConfirmDialog
          heading="Cancel shift"
          label={event.name}
          confirmText="Cancel shift"
          danger
          pending={run.isPending}
          error={failure}
          onClose={close}
          onConfirm={() => setShiftStatus(dialog.shift, 'cancelled')}
        >
          <p>
            &ldquo;{dialog.shift.name}&rdquo; no longer counts towards staffing and closes for signup. Existing
            assignments are kept for the history.
          </p>
        </ConfirmDialog>
      )}
      {dialog?.kind === 'delete-shift' && (
        <ConfirmDialog
          heading="Delete shift"
          label={event.name}
          confirmText="Delete shift"
          fate="permanent"
          danger
          pending={run.isPending}
          error={failure}
          onClose={close}
          onConfirm={() =>
            run.mutate(() => deleteEventShift(event.id, dialog.shift.id, { expectedVersion: dialog.shift.version }))
          }
        >
          <p>
            &ldquo;{dialog.shift.name}&rdquo; and its positions are removed. Only shifts that never had an assignment
            can be deleted; cancel the shift otherwise.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** The day-grouped list: programme items with the shifts linked to them, other shifts by their own start. */
function ScheduleList({
  refEvent,
  sessions,
  shifts,
  selectedId,
  onSelect,
  selection,
  attendanceOf,
  onAttendees,
  canSignup,
  closed,
  renderSession,
}: {
  refEvent: ShiftRef['event'];
  sessions: EventSession[];
  shifts: EventParticipationShift[];
  selectedId: string | null;
  onSelect: (shiftId: string) => void;
  selection?: Selection;
  attendanceOf: (target: { sessionId?: string; shiftId?: string }) => EventAttendance | undefined;
  onAttendees: (target: RegistrationTarget) => void;
  canSignup: boolean;
  closed: boolean;
  renderSession: (session: EventSession, showDate: boolean) => ReactNode;
}) {
  const today = dateOf(new Date());
  type Entry =
    | { kind: 'shift'; shift: EventParticipationShift; sort: string; under: boolean }
    | { kind: 'session'; session: EventSession; sort: string };
  const groups = new Map<string, Entry[]>();
  const add = (startsAt: string, entry: Entry) => {
    const key = dateOf(startsAt);
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  };
  const byId = new Map(sessions.map((session) => [session.id, session]));
  for (const session of sessions) add(session.startsAt, { kind: 'session', session, sort: `${session.startsAt}|0` });
  for (const shift of shifts) {
    const head = shift.sessionId ? byId.get(shift.sessionId) : undefined;
    add(shift.startsAt, {
      kind: 'shift',
      shift,
      under: Boolean(head),
      sort: head ? `${head.startsAt}|1|${shift.startsAt}` : `${shift.startsAt}|1`,
    });
  }
  for (const list of groups.values()) list.sort((a, b) => a.sort.localeCompare(b.sort));
  const startOf = (entry: Entry) => (entry.kind === 'shift' ? entry.shift.startsAt : entry.session.startsAt);

  return (
    <div className={`od-list evl-list${selection ? ' is-selecting' : ''}`} role="list">
      <div className="od-row od-row--head evl-row" aria-hidden="true">
        <span>Date</span>
        <span>Time</span>
        <span>Programme and shifts</span>
        <span className="evl-places-head">Places</span>
        <span />
      </div>
      {[...groups]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, entries]) => (
          <Fragment key={day}>
            <div className="od-week" role="presentation">
              <span>{longDate(day)}</span>
              {day === today && <small>today</small>}
            </div>
            {entries.map((entry, index) => {
              const previous = entries[index - 1];
              const sameDate = previous !== undefined && dateOf(startOf(previous)) === dateOf(startOf(entry));
              if (entry.kind === 'session')
                return <Fragment key={entry.session.id}>{renderSession(entry.session, !sameDate)}</Fragment>;
              return (
                <ShiftRows
                  key={entry.shift.id}
                  refOf={{ event: refEvent, shift: entry.shift }}
                  showDate={!sameDate}
                  today={today}
                  underSession={entry.under}
                  selected={selectedId === entry.shift.id}
                  onSelect={() => onSelect(entry.shift.id)}
                  selection={selection}
                  attendance={attendanceOf({ shiftId: entry.shift.id })}
                  onAttendees={() => onAttendees({ shiftId: entry.shift.id, name: entry.shift.name })}
                  canSignup={canSignup}
                  closed={closed}
                />
              );
            })}
          </Fragment>
        ))}
    </div>
  );
}

function ShiftRows({
  refOf,
  showDate,
  today,
  underSession,
  selected,
  onSelect,
  selection,
  attendance,
  onAttendees,
  canSignup,
  closed,
}: {
  refOf: ShiftRef;
  showDate: boolean;
  today: string;
  underSession: boolean;
  selected: boolean;
  onSelect: () => void;
  selection?: Selection;
  attendance?: EventAttendance;
  onAttendees: () => void;
  canSignup: boolean;
  closed: boolean;
}) {
  const { shift } = refOf;
  const single = shift.positions.length === 1 ? shift.positions[0] : null;
  const date = dateOf(shift.startsAt);
  const relative = relativeDay(date, today);
  const time = fmtRange(shift.startsAt, shift.endsAt);
  const mine = shift.positions.some(isMine);
  const state = mine ? 'mine' : shift.positions.some((item) => item.joinable) ? 'open' : 'neutral';
  const key = `shift:${shift.id}`;
  const checked = Boolean(selection?.checked.has(key));
  const select = () => (selection ? selection.toggle(key) : onSelect());
  const highlighted = selection ? checked : selected;
  const tag = SHIFT_STATUS_TAG[shift.status];
  const onKey = (press: KeyboardEvent) => {
    if (press.target === press.currentTarget && (press.key === 'Enter' || press.key === ' ')) {
      press.preventDefault();
      select();
    }
  };
  return (
    <>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the row holds its own buttons; Enter and Space open it, like the click */}
      <div
        className={`od-row evl-row state-${state}${highlighted ? ' is-selected' : ''}${single && !attendance ? '' : ' has-slots'}${underSession ? ' evl-in-session' : ''}`}
        role="listitem"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard entry to the row's click action
        tabIndex={0}
        aria-current={selected ? 'true' : undefined}
        aria-label={`${shift.name}, ${longDate(date)}, ${time}`}
        onClick={select}
        onKeyDown={onKey}
      >
        {selection && (
          <span className="od-check" role="presentation" onClick={(click) => click.stopPropagation()}>
            <Checkbox
              id={`evl-check-${shift.id}`}
              labelText={`Select ${shift.name} ${time}`}
              hideLabel
              checked={checked}
              onChange={() => selection.toggle(key)}
            />
          </span>
        )}
        <DateBlock instant={showDate ? shift.startsAt : undefined} />
        <span className="od-when">
          <b>{time}</b>
          {relative && showDate && <small>{relative}</small>}
        </span>
        <span className="evl-what">
          <b className={shift.status === 'cancelled' ? 'ev-struck' : undefined}>
            {shift.name}
            {single && single.name !== shift.name && <span className="evl-pos"> · {single.name}</span>}
            {tag && (
              <Tag size="sm" type={tag.type} className="evl-inline-tag">
                {tag.label}
              </Tag>
            )}
          </b>
          {shift.description && <small>{shift.description}</small>}
        </span>
        <span className="od-col">{single && <PlaceDots position={single} />}</span>
        <span className="od-act">
          {selection ? null : single ? (
            <RowAction refOf={refOf} position={single} />
          ) : shift.positions.length === 0 ? (
            <span className="evl-act-note">No positions yet</span>
          ) : (
            <span className="evl-act-note">{shift.positions.length} positions</span>
          )}
        </span>
      </div>
      {!single &&
        shift.positions.map((item) => (
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- mouse shortcut to the detail the shift row opens from the keyboard
          <div
            key={item.id}
            className={`od-row od-row--slot evl-row state-${isMine(item) ? 'mine' : item.joinable ? 'open' : 'neutral'}${highlighted ? ' is-selected' : ''}`}
            role="listitem"
            aria-label={`${shift.name}: ${item.name}`}
            onClick={select}
          >
            <span className="od-date od-date--same" aria-hidden="true" />
            <span />
            <span className="od-when--slot evl-slotname">{item.name}</span>
            <span className="od-col">
              <PlaceDots position={item} />
            </span>
            <span className="od-act">{!selection && <RowAction refOf={refOf} position={item} />}</span>
          </div>
        ))}
      {attendance && (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- the attendee fan is the keyboard path
        <div
          className={`od-row od-row--slot evl-row evl-row--attend state-neutral${highlighted ? ' is-selected' : ''}`}
          role="listitem"
          aria-label={`${shift.name}: attendees`}
          onClick={selection ? select : onAttendees}
        >
          <span className="od-date od-date--same" aria-hidden="true" />
          <span />
          <span className="od-when--slot evl-slotname">Attendees</span>
          <span className="od-col">
            <AttendDots attendance={attendance} onClick={selection ? undefined : onAttendees} />
          </span>
          <span className="od-act" onClick={(click) => click.stopPropagation()} role="presentation">
            {!selection && (
              <AttendButton
                eventId={refOf.event.eventId}
                attendance={attendance}
                canSignup={canSignup}
                disabled={closed}
              />
            )}
          </span>
        </div>
      )}
    </>
  );
}

/** A programme item heading the shifts linked to it; with registrations it shows its attendees like a position. */
function SessionRow({
  session,
  showDate,
  attendance,
  selection,
  eventId,
  canSignup,
  closed,
  selected,
  onSelect,
}: {
  session: EventSession;
  showDate: boolean;
  attendance?: EventAttendance;
  selection?: Selection;
  eventId: string;
  canSignup: boolean;
  closed: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const key = `session:${session.id}`;
  const checked = Boolean(selection?.checked.has(key));
  const name = session.name || 'Programme item';
  const select = () => (selection ? selection.toggle(key) : onSelect());
  const onKey = (press: KeyboardEvent) => {
    if (press.target === press.currentTarget && (press.key === 'Enter' || press.key === ' ')) {
      press.preventDefault();
      select();
    }
  };
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the row holds its own buttons; Enter and Space open it, like the click
    <div
      className={`od-row evl-row evl-session${(selection ? checked : selected) ? ' is-selected' : ''}`}
      role="listitem"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard entry to the row's click action
      tabIndex={0}
      aria-current={selected ? 'true' : undefined}
      aria-label={`Programme: ${name}`}
      onClick={select}
      onKeyDown={onKey}
    >
      {selection && (
        <span className="od-check" role="presentation" onClick={(click) => click.stopPropagation()}>
          <Checkbox
            id={`evl-check-${session.id}`}
            labelText={`Select ${name}`}
            hideLabel
            checked={checked}
            onChange={() => selection.toggle(key)}
          />
        </span>
      )}
      <DateBlock instant={showDate ? session.startsAt : undefined} />
      <span className="od-when">
        <b>{fmtRange(session.startsAt, session.endsAt)}</b>
        <small>Programme</small>
      </span>
      <span className="evl-what">
        <b className={session.status === 'cancelled' ? 'ev-struck' : undefined}>
          {name}
          {session.status === 'cancelled' && (
            <Tag size="sm" type="red" className="evl-inline-tag">
              Cancelled
            </Tag>
          )}
          {!session.isPublic && (
            <Tag size="sm" type="cool-gray" className="evl-inline-tag">
              Internal
            </Tag>
          )}
        </b>
        <small>{[session.location, session.description].filter(Boolean).join(' · ')}</small>
      </span>
      <span className="od-col">{attendance && <AttendDots attendance={attendance} />}</span>
      <span className="od-act evl-row-tools" onClick={(click) => click.stopPropagation()} role="presentation">
        {!selection && attendance && (
          <AttendButton eventId={eventId} attendance={attendance} canSignup={canSignup} disabled={closed} />
        )}
      </span>
    </div>
  );
}
