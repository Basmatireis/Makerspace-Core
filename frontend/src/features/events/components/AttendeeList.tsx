import { Email, UserMultiple } from '@carbon/icons-react';
import { Button, Tag } from '@carbon/react';
import { lazy, Suspense, useState } from 'react';
import type { EventAttendance } from '../../../api/generated/models';
import { DetailPanelSection } from '../../../app/components/DetailPanel';
import { initials } from '../home/model';
import { attendanceRules, placesLeft, rulesLabel } from '../rules';
import { AttendButton } from './AttendButton';

const InviteDialog = lazy(() => import('../dialogs/InviteDialog').then((m) => ({ default: m.InviteDialog })));

/**
 * The people coming to one registration, by name where the viewer may see names, with Register or Cancel for the
 * signed-in member and the free places after them. Organizers open the attendee list to add or remove people.
 */
export function AttendeeSection({
  eventId,
  attendance,
  canSignup,
  closed,
  onManage,
  inviteLabel,
}: {
  eventId: string;
  attendance: EventAttendance;
  canSignup: boolean;
  closed: boolean;
  /** Opens the attendee dialog; absent without permission. */
  onManage?: () => void;
  /** What people are invited to; absent where the viewer may not invite or the event takes no invitations. */
  inviteLabel?: string;
}) {
  const people = attendance.attendees;
  const left = placesLeft(attendance);
  const [inviting, setInviting] = useState(false);
  return (
    <DetailPanelSection
      title={`Attendees · ${attendance.attendeeCount}${attendance.capacity ? ` of ${attendance.capacity}` : ''}`}
      action={
        attendance.myAttendeeId ? (
          <Tag size="sm" type="green">
            You&apos;re coming
          </Tag>
        ) : attendance.invitation === 'pending' ? (
          <Tag size="sm" type="purple">
            You&apos;re invited
          </Tag>
        ) : attendance.invitation === 'declined' ? (
          <Tag size="sm" type="gray">
            You declined
          </Tag>
        ) : left === 0 ? (
          <Tag size="sm" type="gray">
            Full
          </Tag>
        ) : undefined
      }
    >
      <ul className="evl-people">
        {(people ?? []).map((person) => {
          const name = [person.firstName, person.lastName].filter(Boolean).join(' ');
          const me = person.id === attendance.myAttendeeId;
          return (
            <li key={person.id}>
              <i className={`od-av${me ? ' is-me' : person.isAnonymous || !name ? ' od-av--anon' : ''}`}>
                {!me && name ? initials(name) : ''}
              </i>
              <span>{me ? 'You' : person.isAnonymous ? 'Anonymous' : name || 'Personal data erased'}</span>
              {me && <AttendButton eventId={eventId} attendance={attendance} canSignup={canSignup} disabled={closed} />}
            </li>
          );
        })}
        {!people && attendance.attendeeCount > 0 && (
          <li>
            <span className="ev-secondary">
              {attendance.attendeeCount} coming
              {attendance.myAttendeeId ? ', you too' : ''}
            </span>
            {attendance.myAttendeeId && (
              <AttendButton eventId={eventId} attendance={attendance} canSignup={canSignup} disabled={closed} />
            )}
          </li>
        )}
        {!attendance.myAttendeeId && left !== 0 && (
          <li className="evl-people__free">
            <i className="od-av od-av--free is-needed" />
            <span>{left == null ? 'Open registration' : left === 1 ? '1 place free' : `${left} places free`}</span>
            <span className="evl-people__acts">
              <AttendButton eventId={eventId} attendance={attendance} canSignup={canSignup} disabled={closed} decline />
            </span>
          </li>
        )}
      </ul>
      <p className="evl-policy-line">
        Who can register: {rulesLabel(attendanceRules(attendance), () => attendance.roles.map((role) => role.name))}
      </p>
      {attendance.invitation && !attendance.myAttendeeId && (
        <p className="evl-policy-line">You were invited, so you can register even if the rules above leave you out.</p>
      )}
      {(onManage || inviteLabel) && (
        <div className="ev-inline">
          {onManage && (
            <Button kind="ghost" size="sm" renderIcon={UserMultiple} onClick={onManage}>
              Manage attendees
            </Button>
          )}
          {inviteLabel && (
            <Button kind="ghost" size="sm" renderIcon={Email} onClick={() => setInviting(true)}>
              Invite people
            </Button>
          )}
        </div>
      )}
      {inviting && inviteLabel && (
        <Suspense fallback={null}>
          <InviteDialog
            eventId={eventId}
            attendanceId={attendance.id}
            label={inviteLabel}
            onClose={() => setInviting(false)}
          />
        </Suspense>
      )}
    </DetailPanelSection>
  );
}
