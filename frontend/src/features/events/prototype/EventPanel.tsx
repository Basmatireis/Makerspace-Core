import { Close, Edit, Launch } from '@carbon/icons-react';
import { Button, IconButton } from '@carbon/react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { DetailPanel, DetailPanelHead, DetailPanelSection } from '../../../app/components/DetailPanel';
import { dateOf, shortDate } from '../../opendays/model/dates';
import { FillMeter } from '../components/FillMeter';
import { EventDetailsModal } from './edit';
import { ended, filledOf, rangeLabel, requiredOf, shortOf, type ProtoEvent } from './model';
import { shiftTime, StatusTag } from './parts';
import { attendanceLabel, PolicyTag } from './policy';

/**
 * PROTOTYPE: the event beside the events table, so organizers can scan staffing, registrations and tasks without
 * leaving the list. Open event goes to the full page.
 */
export function EventPanel({ event, onClose }: { event: ProtoEvent; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  const today = dateOf(new Date());
  const upcoming = [...event.shifts]
    .filter((shift) => !ended(shift))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const short = upcoming.filter((shift) => shortOf(shift) > 0);
  const openTasks = [...event.tasks].filter((task) => !task.done).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  return (
    <DetailPanel className="od-detail">
      <DetailPanelHead
        title={event.name}
        meta={rangeLabel(event)}
        secondary={event.location}
        helper={`Owner: ${event.owner}`}
        actions={
          <IconButton kind="ghost" size="sm" label="Close" onClick={onClose}>
            <Close />
          </IconButton>
        }
      />
      <div className="evp-panel-tags">
        <StatusTag event={event} />
      </div>
      {event.description && <p className="evp-panel-text">{event.description}</p>}
      <DetailPanelSection title="Staffing">
        {requiredOf(event) === 0 ? (
          <p className="od-hint">No shifts yet.</p>
        ) : (
          <>
            <FillMeter filled={filledOf(event)} required={requiredOf(event)} />
            <ul className="evp-panel-list">
              {(short.length ? short : upcoming).slice(0, 6).map((shift) => (
                <li key={shift.id}>
                  <span>
                    {shift.name}
                    <small>
                      {shortDate(dateOf(shift.startsAt))} · {shiftTime(shift)}
                    </small>
                  </span>
                  <span className={shortOf(shift) > 0 ? 'ev-overdue' : 'ev-secondary'}>
                    {shortOf(shift) > 0 ? `${shortOf(shift)} missing` : 'Staffed'}
                  </span>
                </li>
              ))}
            </ul>
            {short.length > 6 && <p className="od-hint">+{short.length - 6} more short-staffed shifts</p>}
          </>
        )}
      </DetailPanelSection>
      <DetailPanelSection title="Registration">
        {event.attendance ? (
          <p className="evp-panel-text">
            {attendanceLabel(event)} · <PolicyTag policy={event.attendance.policy} />
          </p>
        ) : (
          <p className="od-hint">This event takes no registrations.</p>
        )}
      </DetailPanelSection>
      <DetailPanelSection title="Open tasks">
        {openTasks.length === 0 ? (
          <p className="od-hint">Nothing open.</p>
        ) : (
          <ul className="evp-panel-list">
            {openTasks.map((task) => (
              <li key={task.id}>
                <span>
                  {task.title}
                  {task.assignee && <small>{task.assignee}</small>}
                </span>
                <span className={task.dueOn < today ? 'ev-overdue' : 'ev-secondary'}>
                  {task.dueOn < today ? 'Overdue' : shortDate(task.dueOn)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DetailPanelSection>
      <div className="evp-panel-actions">
        <Button kind="secondary" renderIcon={Edit} onClick={() => setEditing(true)}>
          Edit details
        </Button>
        <Button kind="primary" renderIcon={Launch} as={Link} to={`/events/prototype/${event.id}`}>
          Open event
        </Button>
      </div>
      {editing && <EventDetailsModal event={event} onClose={() => setEditing(false)} />}
    </DetailPanel>
  );
}
