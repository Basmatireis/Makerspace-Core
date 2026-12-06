import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@carbon/react';
import { Link } from 'react-router-dom';
import { dateOf } from '../../opendays/model/dates';
import { FillMeter } from '../components/FillMeter';
import { filledOf, rangeLabel, requiredOf, type ProtoEvent } from './model';
import { StatusTag } from './parts';
import { attendanceLabel } from './policy';

/**
 * PROTOTYPE: the events table, for the organizers only (helpers have the upcoming shift list alone). A row click shows the event in the side panel; the event name is a real link to the event page, for keyboard and
 * screen reader users. Signing up happens on the event page or in the shift lists.
 */
export function EventsTable({
  events,
  selectedId,
  onSelect,
}: {
  events: ProtoEvent[];
  selectedId: string | null;
  onSelect: (eventId: string) => void;
}) {
  return (
    <Table aria-label="Events" className="evp-table evp-table--rows">
      <TableHead>
        <TableRow>
          <TableHeader>Date</TableHeader>
          <TableHeader>Event</TableHeader>
          <TableHeader>Status</TableHeader>
          <TableHeader>Staffing</TableHeader>
          <TableHeader>Attendees</TableHeader>
          <TableHeader>Tasks</TableHeader>
          <TableHeader>Owner</TableHeader>
        </TableRow>
      </TableHead>
      <TableBody>
        {events.map((event) => {
          const overdue = event.tasks.filter((task) => !task.done && task.dueOn < dateOf(new Date())).length;
          const to = `/events/prototype/${event.id}`;
          return (
            <TableRow
              key={event.id}
              className={`evp-row-link${selectedId === event.id ? ' is-selected' : ''}`}
              aria-selected={selectedId === event.id}
              onClick={(click: React.MouseEvent) => {
                if ((click.target as HTMLElement).closest('a')) return;
                onSelect(event.id);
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
              <TableCell>
                <StatusTag event={event} />
              </TableCell>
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
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
