import {
  Link as CarbonLink,
  Table,
  TableBody,
  TableCell,
  TableExpandedRow,
  TableExpandHeader,
  TableExpandRow,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
} from '@carbon/react';
import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { dateOf, shortDate, timeRange } from '../../opendays/model/dates';
import { FillMeter } from '../components/FillMeter';
import { filledOf, inShift, isOrganizer, joinState, rangeOf, requiredOf, type ProtoEvent } from './model';
import { JoinButton, PlaceDots, PositionState, shiftTime, StatusTag } from './parts';
import { AttendButton, attendanceLabel } from './policy';
import { usePrototype } from './store';

function rangeLabel(event: ProtoEvent) {
  const range = rangeOf(event);
  if (!range) return 'No date yet';
  const start = dateOf(range.startsAt);
  const end = dateOf(range.endsAt);
  return start === end
    ? `${shortDate(start)}, ${timeRange(range.startsAt, range.endsAt)}`
    : `${shortDate(start)} – ${shortDate(end)}`;
}

/**
 * PROTOTYPE: the events table. Each row expands to the event's shifts with Join buttons, so a helper can sign up
 * from here as well without opening the event.
 */
export function EventsTable({ events }: { events: ProtoEvent[] }) {
  const { persona } = usePrototype();
  const organizer = isOrganizer(persona);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const openForMe = (event: ProtoEvent) =>
    event.shifts.reduce(
      (sum, shift) =>
        sum + shift.positions.filter((item) => joinState(event, shift, item, persona).kind === 'joinable').length,
      0,
    );
  const columns = organizer ? 9 : 7;

  return (
    <Table aria-label="Events" className="evp-table">
      <TableHead>
        <TableRow>
          <TableExpandHeader aria-label="Show shifts" />
          <TableHeader>Date</TableHeader>
          <TableHeader>Event</TableHeader>
          {organizer && <TableHeader>Status</TableHeader>}
          <TableHeader>Staffing</TableHeader>
          <TableHeader>Attendees</TableHeader>
          {organizer ? (
            <>
              <TableHeader>Tasks</TableHeader>
              <TableHeader>Owner</TableHeader>
            </>
          ) : (
            <TableHeader>For you</TableHeader>
          )}
          {!organizer && <TableHeader>Your shifts</TableHeader>}
        </TableRow>
      </TableHead>
      <TableBody>
        {events.map((event) => {
          const forMe = openForMe(event);
          const mine = event.shifts.filter(inShift);
          const overdue = event.tasks.filter((task) => !task.done && task.dueOn < dateOf(new Date())).length;
          return (
            <Fragment key={event.id}>
              <TableExpandRow
                isExpanded={open.has(event.id)}
                onExpand={() => toggle(event.id)}
                aria-label={open.has(event.id) ? 'Hide shifts' : 'Show shifts'}
              >
                <TableCell>{rangeLabel(event)}</TableCell>
                <TableCell>
                  <div className="ev-cell-stack">
                    <CarbonLink as={Link} to={`/events/prototype/${event.id}`}>
                      <i className="evp-dot" style={{ background: event.accent }} aria-hidden="true" />
                      {event.name}
                    </CarbonLink>
                    <span className="ev-secondary">{event.location}</span>
                  </div>
                </TableCell>
                {organizer && (
                  <TableCell>
                    <StatusTag event={event} />
                  </TableCell>
                )}
                <TableCell>
                  {requiredOf(event) === 0 ? (
                    <span className="ev-secondary">No places</span>
                  ) : (
                    <FillMeter filled={filledOf(event)} required={requiredOf(event)} />
                  )}
                </TableCell>
                <TableCell>
                  {event.attendance ? (
                    <div className="evp-attend-cell">
                      <span>{attendanceLabel(event)}</span>
                      <AttendButton event={event} />
                    </div>
                  ) : (
                    <span className="ev-secondary">—</span>
                  )}
                </TableCell>
                {organizer ? (
                  <>
                    <TableCell>
                      {event.tasks.length === 0 ? (
                        <span className="ev-secondary">—</span>
                      ) : (
                        <span className={overdue ? 'ev-overdue' : undefined}>
                          {event.tasks.filter((task) => task.done).length}/{event.tasks.length}
                          {overdue > 0 && ` · ${overdue} overdue`}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>{event.owner}</TableCell>
                  </>
                ) : (
                  <>
                    <TableCell>
                      {forMe > 0 ? (
                        <Tag size="sm" type="red">
                          {forMe === 1 ? '1 place for you' : `${forMe} places for you`}
                        </Tag>
                      ) : (
                        <span className="ev-secondary">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {mine.length === 0 ? (
                        <span className="ev-secondary">—</span>
                      ) : (
                        <div className="ev-cell-stack">
                          {mine.map((shift) => (
                            <span key={shift.id}>
                              {shift.name} · {shiftTime(shift)}
                            </span>
                          ))}
                        </div>
                      )}
                    </TableCell>
                  </>
                )}
              </TableExpandRow>
              {open.has(event.id) && (
                <TableExpandedRow colSpan={columns}>
                  {event.shifts.length === 0 ? (
                    <p className="ev-secondary">No shifts yet.</p>
                  ) : (
                    <ul className="evp-mini">
                      {event.shifts.map((shift) =>
                        shift.positions.map((position, index) => (
                          <li key={position.id} className={index === 0 ? 'is-first' : undefined}>
                            <span className="evp-mini__when">
                              {index === 0 ? `${shortDate(dateOf(shift.startsAt))}, ${shiftTime(shift)}` : ''}
                            </span>
                            <span className="evp-mini__what">
                              {index === 0 && <b>{shift.name}</b>}
                              <span>{position.name}</span>
                            </span>
                            <PlaceDots event={event} shift={shift} position={position} />
                            <span>
                              <PositionState event={event} shift={shift} position={position} />
                            </span>
                            <span className="od-act">
                              <JoinButton event={event} shift={shift} position={position} kind="tertiary" />
                            </span>
                          </li>
                        )),
                      )}
                    </ul>
                  )}
                </TableExpandedRow>
              )}
            </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}
