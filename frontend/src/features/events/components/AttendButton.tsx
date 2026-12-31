import { Checkmark } from '@carbon/icons-react';
import { Button, Tag } from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  cancelEventAttendee,
  declineEventInvitation,
  registerForEventAttendance,
} from '../../../api/generated/events/events';
import type { EventAttendance } from '../../../api/generated/models';
import { eventMutationMessage } from '../errors';
import { invalidateEvents } from '../queries';
import { attendBlock } from '../rules';

/** One click registers the signed-in member as an attendee; registered members see a tag and can cancel. Invited
 * members accept instead: the same click, named like the question they were asked. */
export function AttendButton({
  eventId,
  attendance,
  canSignup,
  disabled = false,
  size = 'sm',
  decline = false,
}: {
  eventId: string;
  attendance: EventAttendance;
  canSignup: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md';
  /** Offers Decline beside Accept while an invitation waits for an answer. */
  decline?: boolean;
}) {
  const client = useQueryClient();
  const run = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: () => invalidateEvents(client),
  });
  const error = run.isError ? <span className="ev-error">{eventMutationMessage(run.error)}</span> : null;
  if (attendance.myAttendeeId)
    return (
      <span className="ev-inline">
        <Tag size="sm" type="green" renderIcon={Checkmark}>
          You&apos;re coming
        </Tag>
        {!disabled && (
          <Button
            kind="ghost"
            size={size}
            disabled={run.isPending}
            onClick={() => run.mutate(() => cancelEventAttendee(eventId, attendance.myAttendeeId!))}
          >
            Cancel
          </Button>
        )}
        {error}
      </span>
    );
  if (!canSignup || disabled) return null;
  const block = attendBlock(attendance);
  if (block)
    return (
      <Tag size="sm" type={attendance.missingRoles ? 'purple' : 'gray'}>
        {block}
      </Tag>
    );
  return (
    <span className="ev-inline">
      <Button
        kind="tertiary"
        size={size}
        disabled={run.isPending}
        onClick={() => run.mutate(() => registerForEventAttendance(eventId, attendance.id))}
      >
        {attendance.invitation === 'pending' ? 'Accept' : 'Register'}
      </Button>
      {decline && attendance.invitation === 'pending' && (
        <Button
          kind="ghost"
          size={size}
          disabled={run.isPending}
          onClick={() => run.mutate(() => declineEventInvitation(eventId, attendance.id))}
        >
          Decline
        </Button>
      )}
      {error}
    </span>
  );
}
