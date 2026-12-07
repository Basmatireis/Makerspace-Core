import { Close, Launch } from '@carbon/icons-react';
import { Button, IconButton } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { Event } from '../../../api/generated/models';
import { DetailPanel, DetailPanelHead, DetailPanelSection } from '../../../app/components/DetailPanel';
import { InlineLoadingState } from '../../../app/PageState';
import { dateOf, shortDate, timeRange } from '../../opendays/model/dates';
import { FillMeter } from '../components/FillMeter';
import { EventStatusTag, PublicPageTag } from '../components/StatusTags';
import { rangeLabel } from '../format';
import { eventAttendanceQueryOptions, eventShiftsQueryOptions, eventTasksQueryOptions } from '../queries';

/**
 * The event beside the events table, so organizers can scan staffing, registrations and tasks without leaving the
 * list. Open event goes to the full page.
 */
export function EventPanel({ event, onClose }: { event: Event; onClose: () => void }) {
  const shifts = useQuery(eventShiftsQueryOptions(event.id));
  const tasks = useQuery(eventTasksQueryOptions(event.id));
  const attendance = useQuery(eventAttendanceQueryOptions(event.id));
  const now = Date.now();
  const upcoming = (shifts.data?.items ?? [])
    .filter((shift) => shift.status !== 'cancelled' && new Date(shift.endsAt).getTime() >= now)
    .map((shift) => ({
      shift,
      missing: shift.requirements.reduce((sum, item) => sum + Math.max(0, item.requiredCount - item.filledCount), 0),
    }));
  const short = upcoming.filter((item) => item.missing > 0);
  const listed = (short.length ? short : upcoming).slice(0, 6);
  const today = dateOf(new Date());
  const open = (tasks.data?.items ?? [])
    .filter((task) => task.status !== 'done')
    .sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  const registrations = attendance.data?.items ?? [];
  const eventWide = registrations.find((item) => !item.sessionId && !item.shiftId);
  return (
    <DetailPanel className="od-detail">
      <DetailPanelHead
        title={event.name}
        meta={rangeLabel(event)}
        secondary={event.location ?? undefined}
        helper={event.ownerName ? `Owner: ${event.ownerName}` : 'No owner'}
        actions={
          <IconButton kind="ghost" size="sm" label="Close" onClick={onClose}>
            <Close />
          </IconButton>
        }
      />
      <div className="evl-panel-tags">
        <EventStatusTag status={event.status} size="sm" />
        <PublicPageTag event={event} size="sm" />
      </div>
      {event.internalDescription && <p className="evl-panel-text">{event.internalDescription}</p>}
      <DetailPanelSection title="Staffing">
        {event.requiredCount === 0 ? (
          <p className="od-hint">No shifts yet.</p>
        ) : (
          <>
            <FillMeter filled={event.filledCount} required={event.requiredCount} />
            {shifts.isPending && <InlineLoadingState label="Loading shifts" />}
            <ul className="evl-panel-list">
              {listed.map(({ shift, missing }) => (
                <li key={shift.id}>
                  <span>
                    {shift.name}
                    <small>
                      {shortDate(dateOf(shift.startsAt))} · {timeRange(shift.startsAt, shift.endsAt)}
                    </small>
                  </span>
                  <span className={missing > 0 ? 'ev-overdue' : 'ev-secondary'}>
                    {missing > 0 ? `${missing} missing` : 'Staffed'}
                  </span>
                </li>
              ))}
            </ul>
            {short.length > 6 && <p className="od-hint">+{short.length - 6} more short-staffed shifts</p>}
          </>
        )}
      </DetailPanelSection>
      <DetailPanelSection title="Registration">
        {registrations.length === 0 ? (
          <p className="od-hint">This event takes no registrations.</p>
        ) : (
          <p className="evl-panel-text">
            {eventWide
              ? eventWide.capacity == null
                ? `${eventWide.attendeeCount} attending`
                : `${eventWide.attendeeCount} of ${eventWide.capacity} attending`
              : `${registrations.reduce((sum, item) => sum + item.attendeeCount, 0)} attending across ${registrations.length} registrations`}
          </p>
        )}
      </DetailPanelSection>
      <DetailPanelSection title="Open tasks">
        {open.length === 0 ? (
          <p className="od-hint">Nothing open.</p>
        ) : (
          <ul className="evl-panel-list">
            {open.slice(0, 8).map((task) => {
              const due = task.dueAt ? dateOf(task.dueAt) : null;
              return (
                <li key={task.id}>
                  <span>
                    {task.title}
                    {task.assigneeName && <small>{task.assigneeName}</small>}
                  </span>
                  {due && (
                    <span className={due < today ? 'ev-overdue' : 'ev-secondary'}>
                      {due < today ? 'Overdue' : shortDate(due)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </DetailPanelSection>
      <div className="evl-panel-actions">
        <Button kind="primary" renderIcon={Launch} as={Link} to={`/events/${event.id}`}>
          Open event
        </Button>
      </div>
    </DetailPanel>
  );
}
