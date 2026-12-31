import './invitationAnswer.scss';
import { Checkmark } from '@carbon/icons-react';
import { Button, Tag } from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  cancelEventAttendee,
  declineEventInvitation,
  registerForEventAttendance,
} from '../../../api/generated/events/events';
import { eventMutationMessage } from '../errors';
import type { OwnInvitation } from '../invitation';
import { invalidateEvents } from '../queries';
import { placesLeft } from '../rules';

/**
 * Accept and Decline for one invitation, and the answer once given with the other one still on offer. Accepting
 * registers the member, declining after that gives the place back.
 */
export function InvitationAnswer({
  eventId,
  invitation: { attendance, closed },
  canSignup,
  size = 'md',
  onAnswered,
}: {
  eventId: string;
  invitation: OwnInvitation;
  canSignup: boolean;
  size?: 'sm' | 'md';
  onAnswered?: () => void;
}) {
  const client = useQueryClient();
  const answer = useMutation({
    mutationFn: async (accept: boolean): Promise<void> => {
      if (accept) await registerForEventAttendance(eventId, attendance.id);
      else if (attendance.myAttendeeId) await cancelEventAttendee(eventId, attendance.myAttendeeId);
      else await declineEventInvitation(eventId, attendance.id);
    },
    onSuccess: () => onAnswered?.(),
    // After a refusal too: the place may be gone or the invitation answered elsewhere.
    onSettled: () => invalidateEvents(client),
  });
  const accepted = Boolean(attendance.myAttendeeId);
  const declined = !accepted && attendance.invitation === 'declined';
  const answered = accepted || declined;
  const full = !accepted && placesLeft(attendance) === 0;
  return (
    <div className="invitation-answer" role="group" aria-label="Your answer">
      {accepted && (
        <Tag size="sm" type="green" renderIcon={Checkmark}>
          You&apos;re coming
        </Tag>
      )}
      {declined && (
        <Tag size="sm" type="gray">
          You declined
        </Tag>
      )}
      {closed ? (
        <span className="invitation-answer__note">{closed}</span>
      ) : (
        <>
          {full && (
            <Tag size="sm" type="gray">
              Full
            </Tag>
          )}
          {!accepted && !full && canSignup && (
            <Button
              kind={answered ? 'ghost' : 'primary'}
              size={size}
              disabled={answer.isPending}
              onClick={() => answer.mutate(true)}
            >
              Accept
            </Button>
          )}
          {!declined && (
            <Button
              kind={answered ? 'ghost' : 'tertiary'}
              size={size}
              disabled={answer.isPending}
              onClick={() => answer.mutate(false)}
            >
              Decline
            </Button>
          )}
        </>
      )}
      {answer.isError && (
        <span className="invitation-answer__error" role="alert">
          {eventMutationMessage(answer.error)}
        </span>
      )}
    </div>
  );
}
