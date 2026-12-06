import '../styles.scss';
import '../../opendays/opendays.scss';
import './prototype.scss';
import { Add, CheckboxChecked, Edit, Launch, UserMultiple } from '@carbon/icons-react';
import {
  Button,
  Checkbox,
  InlineNotification,
  Modal,
  OverflowMenu,
  OverflowMenuItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  NumberInput,
  Tag,
  Tile,
  Toggle,
} from '@carbon/react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { PanelFrame } from '../../../app/components/PanelFrame';
import { PANEL_DOCK_QUERY, useMediaQuery } from '../../../app/components/useMediaQuery';
import { PageShell } from '../../../app/PageShell';
import { EmptyState } from '../../../app/PageState';
import { SectionTabs } from '../../opendays/components/SectionTabs';
import { dateOf, longDate, shortDate, timeRange } from '../../opendays/model/dates';
import { SummaryStrip } from '../components/Layout';
import { FillMeter } from '../components/FillMeter';
import {
  allShifts,
  ended,
  filledOf,
  inShift,
  initials,
  isPublic,
  policyLabel,
  placesLeft,
  VERIFIED,
  isOrganizer,
  ME,
  rangeOf,
  requiredOf,
  attendanceOf,
  targetName,
  type AttendTarget,
  type ProtoEvent,
  type Session,
  type Task,
} from './model';
import { AttendDots, DateBlock, PrototypeBar, shiftTime, StatusTag } from './parts';
import { AttendButton, attendanceLabel, PolicyEditor, PolicyTag } from './policy';
import { EventDetailsModal, PublicPageModal, SessionModal, ShiftEditHost, ShiftModal, TaskModal } from './edit';
import { BulkPanel } from './bulk';
import { ShiftList } from './ShiftList';
import { ShiftPanel } from './ShiftPanel';
import { PrototypeProvider, usePrototype } from './store';

type Tab = 'schedule' | 'tasks' | 'public';

export function EventPagePrototype() {
  return (
    <PrototypeProvider>
      <EventPage />
    </PrototypeProvider>
  );
}

/**
 * PROTOTYPE `/events/prototype/:id`: one page for helpers and organizers. Helpers start on Shifts (the Open Days
 * list, grouped by day) and join from the row; organizers get the planning tabs next to it instead of a separate
 * edit mode.
 */
function EventPage() {
  const { eventId = '' } = useParams();
  const { find, persona } = usePrototype();
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<'details' | 'shift' | 'session' | Session | null>(null);
  const [attendees, setAttendees] = useState<AttendTarget | null>(null);
  // Select mode, like Select on Open Days: tick programme items and shifts, then change them together.
  const [selecting, setSelecting] = useState(false);
  // Without the docked panel the change form is a sheet over the list, so it opens only on request.
  const docked = useMediaQuery(PANEL_DOCK_QUERY);
  const [bulkSheet, setBulkSheet] = useState(false);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) =>
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const selection = selecting ? { checked, toggle } : undefined;
  const event = find(eventId);
  const organizer = isOrganizer(persona);
  const crumbs = [{ label: 'Events', to: '/events/prototype' }];
  if (!event)
    return (
      <PageShell title="Event" breadcrumbs={crumbs}>
        <EmptyState title="Event not found" />
      </PageShell>
    );

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'schedule', label: 'Schedule', count: event.sessions.length + event.shifts.length },
    ...(organizer
      ? [
          { id: 'tasks' as const, label: 'Tasks', count: event.tasks.filter((task) => !task.done).length },
          { id: 'public' as const, label: 'Public page' },
        ]
      : []),
  ];
  const requested = params.get('tab') as Tab | null;
  const tab: Tab = requested && tabs.some((item) => item.id === requested) ? requested : 'schedule';
  const range = rangeOf(event);
  const refs = allShifts([event]);
  const selectedRef = refs.find((ref) => ref.shift.id === selected) ?? null;

  return (
    <PageShell
      title={event.name}
      width="fluid"
      className="open-days-page evp-page"
      breadcrumbs={crumbs}
      titleAdornment={<StatusTag event={event} />}
      actions={
        <div className="ev-inline">
          <AttendButton event={event} size="md" />
          {event.publicLive && (
            <Button kind="tertiary" renderIcon={Launch} as={Link} to={`/events-prototype/public/${event.id}`}>
              Public page
            </Button>
          )}
          {organizer && (
            <Button renderIcon={Edit} onClick={() => setEditing('details')}>
              Edit details
            </Button>
          )}
        </div>
      }
      tabs={
        <SectionTabs
          label="Event sections"
          sections={tabs}
          selected={tab}
          onChange={(id) => {
            setParams(id === 'schedule' ? {} : { tab: id }, { replace: true });
            setSelected(null);
            setSelecting(false);
          }}
        />
      }
    >
      <div className="od-page">
        <PrototypeBar />
        <SummaryStrip
          label="Event summary"
          items={[
            {
              label: 'Date',
              value: range
                ? dateOf(range.startsAt) === dateOf(range.endsAt)
                  ? `${longDate(dateOf(range.startsAt))}, ${timeRange(range.startsAt, range.endsAt)}`
                  : `${shortDate(dateOf(range.startsAt))} – ${shortDate(dateOf(range.endsAt))}`
                : 'Not set',
            },
            { label: 'Location', value: event.location },
            ...(event.attendance ? [{ label: 'Attendees', value: attendanceLabel(event) }] : []),
            { label: 'Staffing', value: <FillMeter filled={filledOf(event)} required={requiredOf(event)} /> },
            {
              label: 'Your shifts',
              value:
                event.shifts
                  .filter(inShift)
                  .map((shift) => `${shift.name} ${shiftTime(shift)}`)
                  .join(', ') || '—',
            },
          ]}
        />
        {event.status === 'draft' && (
          <InlineNotification
            kind="info"
            lowContrast
            hideCloseButton
            title="Draft"
            subtitle="Helpers cannot see this event or sign up yet."
          />
        )}
        <ShiftEditHost />
        {editing === 'details' && <EventDetailsModal event={event} onClose={() => setEditing(null)} />}
        {editing === 'shift' && <ShiftModal event={event} shift={null} onClose={() => setEditing(null)} />}
        {editing === 'session' && <SessionModal event={event} session={null} onClose={() => setEditing(null)} />}
        {editing && typeof editing === 'object' && (
          <SessionModal event={event} session={editing} onClose={() => setEditing(null)} />
        )}
        {attendees && <AttendeesModal event={event} target={attendees} onClose={() => setAttendees(null)} />}
        {tab === 'schedule' && (
          <div className="od-split">
            <div className="od-main">
              {organizer && (
                <div className="evp-toolbar">
                  {selecting && (
                    <span className="evp-toolbar__note">
                      {checked.size ? `${checked.size} selected` : 'Pick programme items and shifts'}
                    </span>
                  )}
                  <Button
                    kind="ghost"
                    size="lg"
                    aria-pressed={selecting}
                    renderIcon={selecting ? undefined : CheckboxChecked}
                    onClick={() => {
                      setSelecting((value) => !value);
                      setChecked(new Set());
                      setSelected(null);
                    }}
                  >
                    {selecting ? 'Done' : 'Select'}
                  </Button>
                  {selecting && !docked && (
                    <Button kind="primary" size="lg" disabled={!checked.size} onClick={() => setBulkSheet(true)}>
                      Edit selected
                    </Button>
                  )}
                  {!selecting && (
                    <>
                      <Button
                        kind="ghost"
                        size="lg"
                        renderIcon={UserMultiple}
                        onClick={() => setAttendees({ eventId: event.id })}
                      >
                        Registration
                      </Button>
                      <Button kind="secondary" size="lg" renderIcon={Add} onClick={() => setEditing('session')}>
                        Add programme item
                      </Button>
                      <Button kind="primary" size="lg" renderIcon={Add} onClick={() => setEditing('shift')}>
                        Add shift
                      </Button>
                    </>
                  )}
                </div>
              )}
              {refs.length || event.sessions.length ? (
                <ShiftList
                  refs={refs}
                  group="day"
                  showEvent={false}
                  selectedId={selected}
                  onSelect={setSelected}
                  onAttendees={setAttendees}
                  selection={selection}
                  sessions={{
                    list: event.sessions,
                    render: (session, showDate) => (
                      <SessionRow
                        event={event}
                        session={session}
                        showDate={showDate}
                        organizer={organizer}
                        onEdit={() => setEditing(session)}
                        onAttendees={() => setAttendees({ eventId: event.id, sessionId: session.id })}
                        selection={selection}
                      />
                    ),
                  }}
                />
              ) : (
                <EmptyState
                  title="Nothing planned yet"
                  description="Add programme items for visitors and shifts for helpers."
                />
              )}
            </div>
            <PanelFrame
              label={selecting ? 'Change selected' : 'Shift details'}
              open={selecting ? docked || bulkSheet : Boolean(selectedRef)}
              onClose={() => (selecting ? setBulkSheet(false) : setSelected(null))}
              placeholder={
                <div className="evp-panel-text">
                  <p>{event.description}</p>
                  <p className="ev-secondary">
                    The schedule shows the programme with the shifts that belong to it. Pick a shift to see who is
                    there.
                  </p>
                </div>
              }
            >
              {selecting ? (
                <BulkPanel
                  event={event}
                  checked={checked}
                  onUnselect={toggle}
                  onSelectAll={() =>
                    setChecked(
                      new Set([
                        ...event.sessions.map((session) => `session:${session.id}`),
                        ...event.shifts.map((shift) => `shift:${shift.id}`),
                      ]),
                    )
                  }
                  onClear={() => setChecked(new Set())}
                  onDone={() => {
                    setSelecting(false);
                    setBulkSheet(false);
                    setChecked(new Set());
                  }}
                />
              ) : (
                selectedRef && <ShiftPanel refOf={selectedRef} onClose={() => setSelected(null)} />
              )}
            </PanelFrame>
          </div>
        )}
        {tab === 'tasks' && <Tasks event={event} />}
        {tab === 'public' && <PublicTab event={event} />}
      </div>
    </PageShell>
  );
}

/** A programme item heading the shifts linked to it; with registrations it shows its attendees like a position. */
function SessionRow({
  event,
  session,
  showDate,
  organizer,
  onEdit,
  onAttendees,
  selection,
}: {
  event: ProtoEvent;
  session: Session;
  showDate: boolean;
  organizer: boolean;
  onEdit: () => void;
  onAttendees: () => void;
  selection?: { checked: ReadonlySet<string>; toggle: (key: string) => void };
}) {
  const { setSessionPublic } = usePrototype();
  const target = { eventId: event.id, sessionId: session.id };
  const key = `session:${session.id}`;
  const checked = Boolean(selection?.checked.has(key));
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- in select mode the checkbox is the keyboard path
    <div
      className={`od-row evp-row evp-session${checked ? ' is-selected' : ''}`}
      role="listitem"
      aria-label={`Programme: ${session.name}`}
      onClick={selection ? () => selection.toggle(key) : undefined}
    >
      {selection && (
        <span className="od-check" role="presentation" onClick={(click) => click.stopPropagation()}>
          <Checkbox
            id={`evp-check-${session.id}`}
            labelText={`Select ${session.name}`}
            hideLabel
            checked={checked}
            onChange={() => selection.toggle(key)}
          />
        </span>
      )}
      <DateBlock instant={showDate ? session.startsAt : undefined} />
      <span className="od-when">
        <b>{timeRange(session.startsAt, session.endsAt)}</b>
        <small>Programme</small>
      </span>
      <span className="evp-what">
        <b>
          {session.name}
          {session.isPublic === false && (
            <Tag size="sm" type="cool-gray" className="evp-inline-tag">
              Internal
            </Tag>
          )}
        </b>
        <small>{[session.location, session.description].filter(Boolean).join(' · ')}</small>
      </span>
      <span className="od-col">
        {session.attendance && (
          <AttendDots attendance={session.attendance} onClick={selection ? undefined : onAttendees} />
        )}
      </span>
      <span className="od-act evp-row-tools">
        {!selection && session.attendance && <AttendButton event={event} target={target} />}
        {organizer && !selection && (
          <OverflowMenu size="sm" flipped iconDescription={`Actions for ${session.name}`}>
            <OverflowMenuItem itemText="Edit" onClick={onEdit} />
            <OverflowMenuItem
              itemText={session.attendance ? 'Attendees' : 'Take registrations'}
              onClick={onAttendees}
            />
            <OverflowMenuItem
              itemText={session.isPublic === false ? 'Show on public page' : 'Hide from public page'}
              onClick={() => setSessionPublic(event.id, session.id, session.isPublic === false)}
            />
          </OverflowMenu>
        )}
      </span>
    </div>
  );
}

function Tasks({ event }: { event: ProtoEvent }) {
  const today = dateOf(new Date());
  const [editing, setEditing] = useState<Task | 'new' | null>(null);
  return (
    <div className="ev-stack">
      <div className="evp-toolbar">
        <Button kind="primary" size="lg" renderIcon={Add} onClick={() => setEditing('new')}>
          Add task
        </Button>
      </div>
      {editing && (
        <TaskModal event={event} task={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
      {event.tasks.length === 0 ? (
        <EmptyState title="No tasks" />
      ) : (
        <Table aria-label="Tasks" size="md">
          <TableHead>
            <TableRow>
              <TableHeader>Task</TableHeader>
              <TableHeader>Due</TableHeader>
              <TableHeader>Who</TableHeader>
              <TableHeader>Status</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {[...event.tasks]
              .sort((a, b) => Number(a.done) - Number(b.done) || a.dueOn.localeCompare(b.dueOn))
              .map((task) => (
                <TableRow key={task.id} className="evp-row-link" onClick={() => setEditing(task)}>
                  <TableCell>
                    <button
                      type="button"
                      className="evp-row-link__name evp-plain-button"
                      onClick={() => setEditing(task)}
                    >
                      {task.title}
                    </button>
                  </TableCell>
                  <TableCell>{task.dueOn === '9999-12-31' ? '—' : shortDate(task.dueOn)}</TableCell>
                  <TableCell>{task.assignee ?? <span className="ev-overdue">Nobody</span>}</TableCell>
                  <TableCell>
                    {task.done ? (
                      <Tag size="sm" type="green">
                        Done
                      </Tag>
                    ) : task.dueOn < today ? (
                      <Tag size="sm" type="red">
                        Overdue
                      </Tag>
                    ) : (
                      <Tag size="sm" type="gray">
                        Open
                      </Tag>
                    )}
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function PublicTab({ event }: { event: ProtoEvent }) {
  const { setPositionPolicy } = usePrototype();
  const [editing, setEditing] = useState(false);
  const allPlaces = event.shifts
    .filter((shift) => !ended(shift))
    .flatMap((shift) => shift.positions.map((position) => ({ shift, position })));
  return (
    <div className="evp-public-tab">
      <Tile>
        <h3 className="evp-h3">{event.publicLive ? 'The public page is live' : 'The public page is not live'}</h3>
        <p className="ev-secondary">
          {event.publicLive
            ? 'Visitors see the programme and can take the places marked for public signup.'
            : 'Add a public title and description, then put it live.'}
        </p>
        {event.publicTitle && (
          <dl className="evp-public-summary">
            <dt>Title</dt>
            <dd>{event.publicTitle}</dd>
            <dt>Description</dt>
            <dd>{event.publicDescription || '—'}</dd>
          </dl>
        )}
        <div className="ev-inline">
          <Button kind="tertiary" size="sm" renderIcon={Edit} onClick={() => setEditing(true)}>
            Edit public page
          </Button>
          {event.publicLive && (
            <Button kind="ghost" size="sm" renderIcon={Launch} as={Link} to={`/events-prototype/public/${event.id}`}>
              Open public page
            </Button>
          )}
        </div>
        {editing && <PublicPageModal event={event} onClose={() => setEditing(false)} />}
      </Tile>
      <Tile>
        <h3 className="evp-h3">What visitors see</h3>
        <p className="ev-secondary">
          Places open to everyone are always listed. Member-only places stay hidden unless you tick Shown; visitors then
          get a Sign in button. Programme items are shown or hidden under Programme.
        </p>
        <ul className="evp-people evp-visibility">
          {allPlaces.map(({ shift, position }) => (
            <li key={position.id}>
              <span>
                {shift.name} · {position.name}
                <small className="evp-kind"> · {policyLabel(position.policy)}</small>
              </span>
              {isPublic(position.policy) ? (
                <Tag size="sm" type="teal">
                  Always shown
                </Tag>
              ) : (
                <Checkbox
                  id={`vis-${position.id}`}
                  labelText="Shown"
                  checked={Boolean(position.policy.showPublicly)}
                  onChange={(_change, { checked }) =>
                    setPositionPolicy(position.id, { ...position.policy, showPublicly: checked })
                  }
                />
              )}
            </li>
          ))}
        </ul>
      </Tile>
    </div>
  );
}

const KIND_LABEL = { member: 'Member', verified: 'E-mail confirmed', anonymous: 'Anonymous' } as const;

/**
 * PROTOTYPE: who is coming to the event, a programme item or a shift. Members register with one click from the
 * schedule; here everyone sees the list, organizers also e-mails, removal and who may register.
 */
function AttendeesModal({ event, target, onClose }: { event: ProtoEvent; target: AttendTarget; onClose: () => void }) {
  const { persona, setAttendance, unattend } = usePrototype();
  const organizer = isOrganizer(persona);
  const attendance = attendanceOf(event, target);
  const left = attendance ? placesLeft(attendance) : null;
  const id = target.sessionId ?? target.shiftId ?? event.id;
  // Off, the dialog holds only the switch. On, the settings sit on top and the list below.
  return createPortal(
    <Modal
      open
      passiveModal
      size={attendance ? 'lg' : 'sm'}
      modalHeading={`Registration · ${targetName(event, target)}`}
      onRequestClose={onClose}
    >
      <div className="evp-reg">
        {organizer && (
          <Toggle
            id={`att-on-${id}`}
            labelText="Take registrations"
            hideLabel
            labelA="Registration off"
            labelB="Registration on"
            toggled={Boolean(attendance)}
            onToggle={(on) => setAttendance(target, on ? { capacity: 20, policy: VERIFIED, attendees: [] } : null)}
          />
        )}
        {attendance && organizer && (
          <div className="evp-reg__settings">
            <NumberInput
              id={`att-cap-${id}`}
              label="Places"
              helperText="0 means no limit."
              min={0}
              value={attendance.capacity ?? 0}
              onChange={(_change, { value }) =>
                setAttendance(target, { ...attendance, capacity: Number(value) > 0 ? Number(value) : null })
              }
            />
            <PolicyEditor
              id={`att-policy-${id}`}
              variant="compact"
              size="md"
              value={attendance.policy}
              onChange={(policy) => setAttendance(target, { ...attendance, policy })}
            />
          </div>
        )}
        {attendance && (
          <section className="evp-reg__list" aria-label="Attendees">
            <div className="evp-reg__head">
              <div>
                <h3 className="evp-h3">Attendees · {attendanceLabel(event, attendance)}</h3>
                <p className="ev-secondary">
                  {left === null ? 'No limit' : left === 0 ? 'Fully booked' : `${left} places left`}
                  {!organizer && (
                    <>
                      {' · '}
                      <PolicyTag policy={attendance.policy} />
                    </>
                  )}
                </p>
              </div>
              <AttendButton event={event} target={target} size="md" />
            </div>
            {attendance.attendees.length === 0 ? (
              <p className="evp-reg__empty">No one has registered yet.</p>
            ) : organizer || attendance.policy.who !== 'anonymous' ? (
              <Table aria-label="Attendees" size="md">
                <TableHead>
                  <TableRow>
                    <TableHeader>Name</TableHeader>
                    <TableHeader>Signed up as</TableHeader>
                    {organizer && <TableHeader>E-mail</TableHeader>}
                    {organizer && (
                      <TableHeader className="ev-col-actions">
                        <span className="cds--visually-hidden">Remove</span>
                      </TableHeader>
                    )}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {attendance.attendees.map((person) => (
                    <TableRow key={person.id}>
                      <TableCell>
                        <span className="evp-person">
                          <i
                            className={`od-av${person.id === ME.id ? ' is-me' : person.kind === 'anonymous' ? ' od-av--anon' : ''}`}
                          >
                            {person.kind === 'anonymous' ? '' : initials(person.name)}
                          </i>
                          {person.id === ME.id ? `${person.name} (you)` : person.name}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Tag
                          size="sm"
                          type={person.kind === 'member' ? 'cool-gray' : person.kind === 'verified' ? 'teal' : 'gray'}
                        >
                          {KIND_LABEL[person.kind ?? 'member']}
                        </Tag>
                      </TableCell>
                      {organizer && <TableCell>{person.email ?? <span className="ev-secondary">—</span>}</TableCell>}
                      {organizer && (
                        <TableCell className="ev-col-actions">
                          <Button kind="ghost" size="sm" onClick={() => unattend(target, person.id)}>
                            Remove
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
          </section>
        )}
      </div>
    </Modal>,
    document.body,
  );
}
