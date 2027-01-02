import './invitationAnswer.scss';
import { Checkmark } from '@carbon/icons-react';
import { Button, Tag } from '@carbon/react';
import type { OwnInvitation } from '../invitation';
import { useInvitationAnswer } from '../useInvitationAnswer';

/** Accept and Decline for one invitation, and the answer once given with the other one still on offer. */
export function InvitationAnswer({
  eventId,
  invitation,
  canSignup,
  size = 'md',
  onAnswered,
}: {
  eventId: string;
  invitation: OwnInvitation;
  canSignup: boolean;
  size?: 'sm' | 'md';
  onAnswered?: (accepted: boolean) => void;
}) {
  const { accepted, declined, full, canAccept, canDecline, pending, error, answer } = useInvitationAnswer({
    eventId,
    invitation,
    canSignup,
    onAnswered,
  });
  const answered = accepted || declined;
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
      {invitation.closed && <span className="invitation-answer__note">{invitation.closed}</span>}
      {full && !invitation.closed && (
        <Tag size="sm" type="gray">
          Full
        </Tag>
      )}
      {canAccept && (
        <Button kind={answered ? 'ghost' : 'primary'} size={size} disabled={pending} onClick={() => answer(true)}>
          Accept
        </Button>
      )}
      {canDecline && (
        <Button kind={answered ? 'ghost' : 'tertiary'} size={size} disabled={pending} onClick={() => answer(false)}>
          Decline
        </Button>
      )}
      {error && (
        <span className="invitation-answer__error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
