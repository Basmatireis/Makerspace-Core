import { Button } from '@carbon/react';
import type { EventAttendance, EventParticipationPosition } from '../../../api/generated/models';
import { dateOf, dayOfMonth, monthShort, weekdayShort } from '../../opendays/model/dates';
import { joinReasonLabel } from '../logic';
import { Fan } from './fan';
import { freeOf, initials, isMine, myAssignment, type ShiftRef } from './model';
import { useJoinLeave } from './useJoinLeave';

export function DateBlock({ instant }: { instant?: string }) {
  if (!instant) return <span className="od-date od-date--same" aria-hidden="true" />;
  const date = dateOf(instant);
  return (
    <span className="od-date">
      <span className="od-date__wd">{weekdayShort(date)}</span>
      <span className="od-date__d">{dayOfMonth(date)}</span>
      <span className="od-date__m">{monthShort(date)}</span>
    </span>
  );
}

/**
 * The places of one position as a fan of avatars, Open Days style: green is you, a blue ring is a free place you can
 * take. Without permission to see names the taken places show as plain dots.
 */
export function PlaceDots({ position }: { position: EventParticipationPosition }) {
  const helpers = position.helpers;
  const taken = helpers
    ? helpers.map((helper, index) => {
        const name = helper.isMe ? 'You' : (helper.displayName ?? (helper.isAnonymous ? 'Anonymous' : 'Helper'));
        return (
          <i
            key={`h-${index}`}
            className={`od-av${helper.isMe ? ' is-me' : helper.displayName ? '' : ' od-av--anon'}`}
            title={name}
          >
            {helper.displayName && !helper.isMe ? initials(helper.displayName) : ''}
          </i>
        );
      })
    : Array.from({ length: position.filledCount }, (_, index) => (
        <i key={`h-${index}`} className={`od-av od-av--anon${index === 0 && isMine(position) ? ' is-me' : ''}`} />
      ));
  const free = Array.from({ length: freeOf(position) }, (_, index) => (
    <i key={`free-${index}`} className={`od-av od-av--free${position.joinable ? ' is-for-me' : ' is-needed'}`} />
  ));
  return (
    <Fan
      dots={[...taken, ...free]}
      count={`${position.filledCount}/${position.requiredCount}`}
      label={`${position.name}: ${position.filledCount} of ${position.requiredCount} filled${
        helpers?.length
          ? ` (${helpers.map((helper) => (helper.isMe ? 'you' : (helper.displayName ?? 'anonymous'))).join(', ')})`
          : ''
      }`}
    />
  );
}

/** Join or Leave; where neither applies, a quiet note says why, so no separate "For you" column is needed. */
export function RowAction({
  refOf,
  position,
  onJoined,
}: {
  refOf: ShiftRef;
  position: EventParticipationPosition;
  onJoined?: (shiftId: string) => void;
}) {
  const { join, leave, pending } = useJoinLeave();
  const assignment = myAssignment(refOf, position);
  if (assignment)
    return assignment.canLeave ? (
      <Button
        kind="ghost"
        size="sm"
        disabled={pending}
        onClick={(click) => {
          click.stopPropagation();
          leave.mutate({ ref: refOf, assignment });
        }}
      >
        Leave
      </Button>
    ) : (
      <span className="evl-act-note">You're in</span>
    );
  if (position.joinable && refOf.event.canSignup)
    return (
      <Button
        kind="tertiary"
        size="sm"
        disabled={pending}
        onClick={(click) => {
          click.stopPropagation();
          onJoined?.(refOf.shift.id);
          join.mutate({ ref: refOf, position });
        }}
      >
        Join
      </Button>
    );
  const note = joinReasonLabel(position);
  return note ? <span className="evl-act-note">{note}</span> : null;
}

/** Attendees as a fan of avatars with the free places after them, like the helper places. */
export function AttendDots({ attendance, onClick }: { attendance: EventAttendance; onClick?: () => void }) {
  const people = (attendance.attendees ?? []).map((person) => {
    const name = [person.firstName, person.lastName].filter(Boolean).join(' ');
    const me = person.id === attendance.myAttendeeId;
    return (
      <i
        key={person.id}
        className={`od-av${me ? ' is-me' : person.isAnonymous || !name ? ' od-av--anon' : ''}`}
        title={me ? 'You' : person.isAnonymous ? 'Anonymous' : name || 'Attendee'}
      >
        {!me && name ? initials(name) : ''}
      </i>
    );
  });
  // Without permission to see names the count alone fills the fan.
  const hidden = Array.from({ length: Math.max(0, attendance.attendeeCount - people.length) }, (_, index) => (
    <i key={`a-${index}`} className="od-av od-av--anon" />
  ));
  const left = attendance.capacity == null ? 0 : Math.max(0, attendance.capacity - attendance.attendeeCount);
  const free = Array.from({ length: left }, (_, index) => <i key={`free-${index}`} className="od-av od-av--free" />);
  return (
    <Fan
      dots={[...people, ...hidden, ...free]}
      onClick={onClick}
      label={`${attendance.attendeeCount} ${attendance.attendeeCount === 1 ? 'attendee' : 'attendees'}${
        attendance.capacity == null ? '' : ` of ${attendance.capacity}`
      }${onClick ? ', show attendees' : ''}`}
      count={
        attendance.capacity == null
          ? `${attendance.attendeeCount} coming`
          : `${attendance.attendeeCount}/${attendance.capacity}`
      }
    />
  );
}
