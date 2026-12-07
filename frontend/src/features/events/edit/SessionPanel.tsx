import { Close, Edit } from '@carbon/icons-react';
import { Button, IconButton, Tag } from '@carbon/react';
import type { ReactNode } from 'react';
import type { EventAttendance, EventParticipationShift, EventSession } from '../../../api/generated/models';
import { DetailPanel, DetailPanelHead, DetailPanelSection } from '../../../app/components/DetailPanel';
import { dateOf, longDate } from '../../opendays/model/dates';
import { AttendButton } from '../components/AttendButton';
import { fmtRange } from '../format';
import { AttendDots } from '../home/parts';

/** A programme item beside the schedule: when and where, its registration and the shifts linked to it. */
export function SessionPanel({
  eventId,
  session,
  shifts,
  attendance,
  canSignup,
  closed,
  onAttendees,
  onEdit,
  menu,
  onSelectShift,
  onClose,
}: {
  eventId: string;
  session: EventSession;
  /** The shifts linked to the programme item. */
  shifts: EventParticipationShift[];
  attendance?: EventAttendance;
  canSignup: boolean;
  closed: boolean;
  onAttendees: () => void;
  /** Opens the edit dialog; absent without permission. */
  onEdit?: () => void;
  /** The organizers' actions. */
  menu?: ReactNode;
  onSelectShift: (shiftId: string) => void;
  onClose: () => void;
}) {
  const name = session.name || 'Programme item';
  return (
    <DetailPanel className="od-detail">
      <DetailPanelHead
        title={name}
        meta={`${longDate(dateOf(session.startsAt))} · ${fmtRange(session.startsAt, session.endsAt)}`}
        secondary={session.location ?? undefined}
        helper={
          <>
            {session.status === 'cancelled' && (
              <Tag size="sm" type="red">
                Cancelled
              </Tag>
            )}
            <Tag size="sm" type={session.isPublic ? 'green' : 'cool-gray'}>
              {session.isPublic ? 'On the public page' : 'Internal'}
            </Tag>
          </>
        }
        actions={
          <>
            {onEdit && (
              <IconButton kind="ghost" size="sm" label="Edit programme item" onClick={onEdit}>
                <Edit />
              </IconButton>
            )}
            {menu}
            <IconButton kind="ghost" size="sm" label="Close" onClick={onClose}>
              <Close />
            </IconButton>
          </>
        }
      />
      {session.description && <p className="evl-panel-text">{session.description}</p>}
      {attendance && (
        <DetailPanelSection
          title={`Attendees · ${attendance.attendeeCount}${attendance.capacity ? ` of ${attendance.capacity}` : ''}`}
          action={<AttendButton eventId={eventId} attendance={attendance} canSignup={canSignup} disabled={closed} />}
        >
          <AttendDots attendance={attendance} onClick={onAttendees} />
        </DetailPanelSection>
      )}
      <DetailPanelSection title="Shifts">
        {shifts.length === 0 ? (
          <p className="ev-secondary">No shifts linked.</p>
        ) : (
          <ul className="evl-people">
            {shifts.map((shift) => (
              <li key={shift.id}>
                <Button kind="ghost" size="sm" onClick={() => onSelectShift(shift.id)}>
                  {shift.name} · {fmtRange(shift.startsAt, shift.endsAt)}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DetailPanelSection>
    </DetailPanel>
  );
}
