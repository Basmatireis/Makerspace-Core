import { Close, UserFollow } from '@carbon/icons-react';
import { Button, IconButton, Link as CarbonLink, Tag } from '@carbon/react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { EventParticipation, EventParticipationPosition } from '../../../api/generated/models';
import { DetailPanel, DetailPanelHead, DetailPanelSection } from '../../../app/components/DetailPanel';
import { dateOf, longDate } from '../../opendays/model/dates';
import { fmtRange } from '../format';
import { AssignDialog } from '../dialogs/AssignDialog';
import { joinReasonLabel } from '../logic';
import { conflictOf, freeOf, initials, isMine, type ShiftRef } from './model';
import { RowAction } from './parts';

/** The shift beside the list: who is there, free places with Join, and Assign for those who may assign. */
export function ShiftPanel({
  refOf,
  events,
  canAssign,
  onClose,
  actions,
  menu,
}: {
  refOf: ShiftRef;
  events: EventParticipation[];
  canAssign: boolean;
  onClose: () => void;
  /** Extra header buttons, such as Edit shift. */
  actions?: ReactNode;
  /** The organizers' overflow menu of the shift. */
  menu?: ReactNode;
}) {
  const { event, shift } = refOf;
  const [assigning, setAssigning] = useState<string | null>(null);
  const session = event.sessions.find((item) => item.id === shift.sessionId);
  const mine = shift.positions.some(isMine);
  const conflict = mine ? undefined : conflictOf(events, refOf);
  return (
    <DetailPanel className="od-detail">
      <DetailPanelHead
        title={shift.name}
        meta={`${longDate(dateOf(shift.startsAt))} · ${fmtRange(shift.startsAt, shift.endsAt)}`}
        secondary={
          <CarbonLink as={Link} to={`/events/${event.eventId}`}>
            {event.eventName}
          </CarbonLink>
        }
        helper={session ? `Programme: ${session.name}${session.location ? ` · ${session.location}` : ''}` : undefined}
        actions={
          <>
            {actions}
            {menu}
            <IconButton kind="ghost" size="sm" label="Close" onClick={onClose}>
              <Close />
            </IconButton>
          </>
        }
      />
      {shift.description && <p className="evl-panel-text">{shift.description}</p>}
      {conflict && (
        <p className="evl-conflict evl-panel-text">
          Overlaps your shift “{conflict.shiftName}”. Joining checks whether both fit.
        </p>
      )}
      {shift.positions.map((position) => (
        <DetailPanelSection
          key={position.id}
          title={`${position.name} · ${position.filledCount} of ${position.requiredCount}`}
          action={<PositionState position={position} />}
        >
          <ul className="evl-people">
            {(position.helpers ?? []).map((helper, index) => (
              <li key={index}>
                <i className={`od-av${helper.isMe ? ' is-me' : helper.displayName ? '' : ' od-av--anon'}`}>
                  {helper.displayName && !helper.isMe ? initials(helper.displayName) : ''}
                </i>
                <span>
                  {helper.isMe ? 'You' : (helper.displayName ?? (helper.isAnonymous ? 'Anonymous helper' : 'Helper'))}
                </span>
                {helper.isMe && <RowAction refOf={refOf} position={position} />}
              </li>
            ))}
            {!position.helpers && position.filledCount > 0 && (
              <li>
                <span className="ev-secondary">{position.filledCount} taken</span>
              </li>
            )}
            {Array.from({ length: freeOf(position) }, (_, index) => (
              <li key={`free-${index}`} className="evl-people__free">
                <i className="od-av od-av--free is-needed" />
                <span>Free place</span>
                {index === 0 && (
                  <span className="evl-people__acts">
                    {canAssign && shift.status !== 'cancelled' && (
                      <Button kind="ghost" size="sm" renderIcon={UserFollow} onClick={() => setAssigning(position.id)}>
                        Assign
                      </Button>
                    )}
                    {!isMine(position) && <RowAction refOf={refOf} position={position} />}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="evl-policy-line">Who can sign up: {whoLabel(position)}</p>
        </DetailPanelSection>
      ))}
      {assigning && (
        <AssignDialog
          eventId={event.eventId}
          shiftId={shift.id}
          requirementId={assigning}
          onClose={() => setAssigning(null)}
        />
      )}
    </DetailPanel>
  );
}

function PositionState({ position }: { position: EventParticipationPosition }) {
  if (isMine(position))
    return (
      <Tag size="sm" type="green">
        You're in
      </Tag>
    );
  if (position.joinable)
    return (
      <Tag size="sm" type="red">
        {freeOf(position) === 1 ? '1 place free' : `${freeOf(position)} places free`}
      </Tag>
    );
  const reason = joinReasonLabel(position);
  return reason ? (
    <Tag size="sm" type={position.reason === 'full' ? 'gray' : 'purple'}>
      {reason}
    </Tag>
  ) : null;
}

function whoLabel(position: EventParticipationPosition): string {
  const who =
    position.roleNames.length > 0
      ? `Members with role ${position.roleNames.join(' or ')}`
      : position.publicSignup === 'anonymous'
        ? 'Anyone, also anonymously'
        : position.publicSignup === 'verified'
          ? 'Anyone with a confirmed e-mail address'
          : 'Any member';
  return position.trainingNames.length > 0 ? `${who}, with training ${position.trainingNames.join(', ')}` : who;
}
