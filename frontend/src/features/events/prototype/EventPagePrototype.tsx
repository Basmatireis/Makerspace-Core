import '../styles.scss';
import '../../opendays/opendays.scss';
import './prototype.scss';
import { Add, Edit, Launch } from '@carbon/icons-react';
import {
  Button,
  Checkbox,
  InlineNotification,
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
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { PanelFrame } from '../../../app/components/PanelFrame';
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
  shortOf,
  type ProtoEvent,
  type Session,
  type Task,
} from './model';
import { PrototypeBar, shiftTime, StatusTag } from './parts';
import { AttendButton, attendanceLabel, PolicyEditor, PolicyTag } from './policy';
import { EventDetailsModal, PublicPageModal, SessionModal, ShiftEditHost, ShiftModal, TaskModal } from './edit';
import { ShiftList } from './ShiftList';
import { ShiftPanel } from './ShiftPanel';
import { PrototypeProvider, usePrototype } from './store';

type Tab = 'shifts' | 'attendees' | 'programme' | 'helpers' | 'tasks' | 'public';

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
  const [editing, setEditing] = useState<'details' | 'shift' | null>(null);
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
    { id: 'shifts', label: 'Shifts', count: event.shifts.length },
    ...(event.attendance || organizer
      ? [{ id: 'attendees' as const, label: 'Attendees', count: event.attendance?.attendees.length }]
      : []),
    { id: 'programme', label: 'Programme', count: event.sessions.length },
    ...(organizer
      ? [
          { id: 'helpers' as const, label: 'Helpers' },
          { id: 'tasks' as const, label: 'Tasks', count: event.tasks.filter((task) => !task.done).length },
          { id: 'public' as const, label: 'Public page' },
        ]
      : []),
  ];
  const requested = params.get('tab') as Tab | null;
  const tab: Tab = requested && tabs.some((item) => item.id === requested) ? requested : 'shifts';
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
            setParams(id === 'shifts' ? {} : { tab: id }, { replace: true });
            setSelected(null);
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
        {tab === 'shifts' && (
          <div className="od-split">
            <div className="od-main">
              {organizer && (
                <div className="evp-toolbar">
                  <Button kind="tertiary" size="sm" renderIcon={Add} onClick={() => setEditing('shift')}>
                    Add shift
                  </Button>
                </div>
              )}
              {refs.length ? (
                <ShiftList refs={refs} group="day" showEvent={false} selectedId={selected} onSelect={setSelected} />
              ) : (
                <EmptyState title="No shifts yet" />
              )}
            </div>
            <PanelFrame
              label="Shift details"
              open={Boolean(selectedRef)}
              onClose={() => setSelected(null)}
              placeholder={
                <div className="evp-panel-text">
                  <p>{event.description}</p>
                  <p className="ev-secondary">Pick a shift to see who is there.</p>
                </div>
              }
            >
              {selectedRef && <ShiftPanel refOf={selectedRef} onClose={() => setSelected(null)} />}
            </PanelFrame>
          </div>
        )}
        {tab === 'attendees' && <Attendees event={event} organizer={organizer} />}
        {tab === 'programme' && <Programme event={event} organizer={organizer} />}
        {tab === 'helpers' && <Helpers event={event} />}
        {tab === 'tasks' && <Tasks event={event} />}
        {tab === 'public' && <PublicTab event={event} />}
      </div>
    </PageShell>
  );
}

function Programme({ event, organizer }: { event: ProtoEvent; organizer: boolean }) {
  const { setSessionPublic } = usePrototype();
  const [editing, setEditing] = useState<Session | 'new' | null>(null);
  return (
    <div className="ev-stack">
      {organizer && (
        <div className="evp-toolbar">
          <Button kind="tertiary" size="sm" renderIcon={Add} onClick={() => setEditing('new')}>
            Add programme item
          </Button>
        </div>
      )}
      {editing && (
        <SessionModal event={event} session={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
      {event.sessions.length === 0 ? (
        <EmptyState title="No programme" description="This event has shifts only, no public programme." />
      ) : (
        <div className="od-list" role="list">
          {event.sessions.map((session) => {
            const shifts = event.shifts.filter((shift) => shift.sessionId === session.id);
            return (
              <div key={session.id} className="od-row evp-row evp-row--session" role="listitem">
                <span className="od-date">
                  <span className="od-date__d">{dateOf(session.startsAt).slice(8)}</span>
                </span>
                <span className="od-when">
                  <b>{timeRange(session.startsAt, session.endsAt)}</b>
                  <small>{shortDate(dateOf(session.startsAt))}</small>
                </span>
                <span className="evp-what">
                  <b>{session.name}</b>
                  {session.description && <small>{session.description}</small>}
                </span>
                <span>{session.location}</span>
                <span className="ev-secondary">
                  {shifts.length} {shifts.length === 1 ? 'shift' : 'shifts'} ·{' '}
                  {shifts.reduce((sum, shift) => sum + shortOf(shift), 0)} places open
                </span>
                <span className="od-act">
                  {organizer ? (
                    <span className="evp-row-tools">
                      <Checkbox
                        id={`pub-${session.id}`}
                        labelText="Public"
                        checked={session.isPublic !== false}
                        onChange={(_change, { checked }) => setSessionPublic(event.id, session.id, checked)}
                      />
                      <Button kind="ghost" size="sm" onClick={() => setEditing(session)}>
                        Edit
                      </Button>
                    </span>
                  ) : session.isPublic === false ? (
                    <Tag size="sm" type="cool-gray">
                      Internal
                    </Tag>
                  ) : null}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Helpers({ event }: { event: ProtoEvent }) {
  const people = new Map<string, { name: string; rows: string[] }>();
  for (const shift of event.shifts)
    for (const position of shift.positions)
      for (const helper of position.helpers) {
        const entry = people.get(helper.id) ?? {
          name: helper.id === ME.id ? `${helper.name} (you)` : helper.name,
          rows: [],
        };
        entry.rows.push(`${shift.name} · ${position.name} (${shiftTime(shift)})`);
        people.set(helper.id, entry);
      }
  const missing = event.shifts.reduce((sum, shift) => sum + shortOf(shift), 0);
  return (
    <div className="ev-stack">
      {missing > 0 && (
        <InlineNotification
          kind="warning"
          lowContrast
          hideCloseButton
          title={`${missing} places still open`}
          subtitle="Assign people from the shift panel under Shifts, or share the Open for me list."
        />
      )}
      <Table aria-label="Helpers" size="md">
        <TableHead>
          <TableRow>
            <TableHeader>Person</TableHeader>
            <TableHeader>Shifts</TableHeader>
            <TableHeader>Count</TableHeader>
          </TableRow>
        </TableHead>
        <TableBody>
          {[...people.values()]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((person) => (
              <TableRow key={person.name}>
                <TableCell>
                  <span className="evp-person">
                    <i className="od-av">{initials(person.name)}</i>
                    {person.name}
                  </span>
                </TableCell>
                <TableCell>
                  <div className="ev-cell-stack">
                    {person.rows.map((row) => (
                      <span key={row}>{row}</span>
                    ))}
                  </div>
                </TableCell>
                <TableCell>{person.rows.length}</TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Tasks({ event }: { event: ProtoEvent }) {
  const today = dateOf(new Date());
  const [editing, setEditing] = useState<Task | 'new' | null>(null);
  return (
    <div className="ev-stack">
      <div className="evp-toolbar">
        <Button kind="tertiary" size="sm" renderIcon={Add} onClick={() => setEditing('new')}>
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

/** PROTOTYPE: visitors and participants. Members register with one click; organizers set who may register. */
function Attendees({ event, organizer }: { event: ProtoEvent; organizer: boolean }) {
  const { setAttendance, unattend } = usePrototype();
  const attendance = event.attendance;
  const left = attendance ? placesLeft(attendance) : null;
  return (
    <div className="evp-attendees">
      <div className="evp-attendees__main">
        {!attendance ? (
          <EmptyState
            title="This event takes no registrations"
            description="Turn them on to let people say they are coming, for example to a workshop."
          />
        ) : (
          <>
            <Tile className="evp-attendees__head">
              <div>
                <p className="ev-secondary">Attendees</p>
                <p className="evp-big">{attendanceLabel(event)}</p>
                <p className="ev-secondary">
                  {left === null ? 'No limit' : left === 0 ? 'Fully booked' : `${left} places left`} · Who can register:{' '}
                  <PolicyTag policy={attendance.policy} />
                </p>
              </div>
              <AttendButton event={event} size="md" />
            </Tile>
            {organizer || attendance.policy.who !== 'anonymous' ? (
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
                          <Button kind="ghost" size="sm" onClick={() => unattend(event.id, person.id)}>
                            Remove
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
          </>
        )}
      </div>
      {organizer && (
        <Tile className="evp-attendees__settings">
          <h3 className="evp-h3">Registration</h3>
          <Toggle
            id={`att-on-${event.id}`}
            labelText="Take registrations"
            labelA="Off"
            labelB="On"
            toggled={Boolean(attendance)}
            onToggle={(on) => setAttendance(event.id, on ? { capacity: 20, policy: VERIFIED, attendees: [] } : null)}
          />
          {attendance && (
            <>
              <NumberInput
                id={`att-cap-${event.id}`}
                label="Places"
                helperText="0 means no limit."
                min={0}
                value={attendance.capacity ?? 0}
                onChange={(_change, { value }) =>
                  setAttendance(event.id, { ...attendance, capacity: Number(value) > 0 ? Number(value) : null })
                }
              />
              <PolicyEditor
                id={`att-policy-${event.id}`}
                value={attendance.policy}
                onChange={(policy) => setAttendance(event.id, { ...attendance, policy })}
              />
              <p className="ev-secondary">
                Helper shifts have their own setting per position, in the shift panel under Shifts.
              </p>
            </>
          )}
        </Tile>
      )}
    </div>
  );
}
