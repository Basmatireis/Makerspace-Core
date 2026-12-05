import '../styles.scss';
import '../../opendays/opendays.scss';
import './prototype.scss';
import { Edit, Launch } from '@carbon/icons-react';
import {
  Button,
  InlineNotification,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
  Tile,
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
  isOrganizer,
  ME,
  rangeOf,
  requiredOf,
  shortOf,
  type ProtoEvent,
} from './model';
import { PrototypeBar, shiftTime, StatusTag } from './parts';
import { ShiftList } from './ShiftList';
import { ShiftPanel } from './ShiftPanel';
import { PrototypeProvider, usePrototype } from './store';

type Tab = 'shifts' | 'programme' | 'helpers' | 'tasks' | 'public';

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
          {event.publicLive && (
            <Button kind="tertiary" renderIcon={Launch} as={Link} to={`/events-prototype/public/${event.id}`}>
              Public page
            </Button>
          )}
          {organizer && (
            <Button renderIcon={Edit} disabled title="Not part of the prototype">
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
        {tab === 'shifts' && (
          <div className="od-split">
            <div className="od-main">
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
        {tab === 'programme' && <Programme event={event} />}
        {tab === 'helpers' && <Helpers event={event} />}
        {tab === 'tasks' && <Tasks event={event} />}
        {tab === 'public' && <PublicTab event={event} />}
      </div>
    </PageShell>
  );
}

function Programme({ event }: { event: ProtoEvent }) {
  if (!event.sessions.length)
    return <EmptyState title="No programme" description="This event has shifts only, no public programme." />;
  return (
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
            <span />
          </div>
        );
      })}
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
  if (!event.tasks.length) return <EmptyState title="No tasks" />;
  return (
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
            <TableRow key={task.id}>
              <TableCell>{task.title}</TableCell>
              <TableCell>{shortDate(task.dueOn)}</TableCell>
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
  );
}

function PublicTab({ event }: { event: ProtoEvent }) {
  const publicPlaces = event.shifts.flatMap((shift) =>
    shift.positions.filter((position) => position.publicSignup).map((position) => ({ shift, position })),
  );
  return (
    <div className="evp-public-tab">
      <Tile>
        <h3 className="evp-h3">{event.publicLive ? 'The public page is live' : 'The public page is not live'}</h3>
        <p className="ev-secondary">
          {event.publicLive
            ? 'Visitors see the programme and can take the places marked for public signup.'
            : 'Add a public title and description, then put it live.'}
        </p>
        {event.publicLive && (
          <Button kind="tertiary" size="sm" renderIcon={Launch} as={Link} to={`/events-prototype/public/${event.id}`}>
            Open public page
          </Button>
        )}
      </Tile>
      <Tile>
        <h3 className="evp-h3">Places for visitors</h3>
        {publicPlaces.length === 0 ? (
          <p className="ev-secondary">No position is open for public signup.</p>
        ) : (
          <ul className="evp-people">
            {publicPlaces.map(({ shift, position }) => (
              <li key={position.id}>
                <span>
                  {shift.name} · {position.name}
                </span>
                <span className="ev-secondary">
                  {position.helpers.length} of {position.required}
                  {ended(shift) ? ' · ended' : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Tile>
    </div>
  );
}
