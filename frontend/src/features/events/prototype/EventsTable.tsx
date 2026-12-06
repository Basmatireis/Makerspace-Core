import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tag } from '@carbon/react';
import { Link, useNavigate } from 'react-router-dom';
import { dateOf, shortDate, timeRange } from '../../opendays/model/dates';
import { FillMeter } from '../components/FillMeter';
import { filledOf, inShift, isOrganizer, joinState, rangeOf, requiredOf, type ProtoEvent } from './model';
import { shiftTime, StatusTag } from './parts';
import { attendanceLabel } from './policy';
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
 * PROTOTYPE: the events table. A whole row opens the event; the event name stays a real link for keyboard and
 * screen reader users. Signing up happens on the event page or in the shift lists.
 */
export function EventsTable({ events }: { events: ProtoEvent[] }) {
  const { persona } = usePrototype();
  const navigate = useNavigate();
  const organizer = isOrganizer(persona);
  const openForMe = (event: ProtoEvent) =>
    event.shifts.reduce(
      (sum, shift) =>
        sum + shift.positions.filter((item) => joinState(event, shift, item, persona).kind === 'joinable').length,
      0,
    );

  return (
    <Table aria-label="Events" className="evp-table evp-table--rows">
      <TableHead>
        <TableRow>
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
            <>
              <TableHeader>For you</TableHeader>
              <TableHeader>Your shifts</TableHeader>
            </>
          )}
        </TableRow>
      </TableHead>
      <TableBody>
        {events.map((event) => {
          const forMe = openForMe(event);
          const mine = event.shifts.filter(inShift);
          const overdue = event.tasks.filter((task) => !task.done && task.dueOn < dateOf(new Date())).length;
          const to = `/events/prototype/${event.id}`;
          return (
            <TableRow
              key={event.id}
              className="evp-row-link"
              onClick={(click: React.MouseEvent) => {
                if ((click.target as HTMLElement).closest('a')) return;
                void navigate(to);
              }}
            >
              <TableCell>{rangeLabel(event)}</TableCell>
              <TableCell>
                <div className="ev-cell-stack">
                  <Link className="evp-row-link__name" to={to}>
                    <i className="evp-dot" style={{ background: event.accent }} aria-hidden="true" />
                    {event.name}
                  </Link>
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
                {event.attendance ? attendanceLabel(event) : <span className="ev-secondary">—</span>}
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
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
