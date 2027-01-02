import { SkeletonText } from '@carbon/react';
import { InvitationAnswer } from '../events/components/InvitationAnswer';
import { useLinkedInvitation } from '../events/useInvitationAnswer';

/** Accept and Decline below the notification of an event invitation; nothing once it was withdrawn. */
export function InvitationActions({
  eventId,
  attendanceId,
  now,
  onAnswered,
}: {
  eventId: string;
  attendanceId: string;
  now: number;
  onAnswered: (accepted: boolean) => void;
}) {
  const { invitation, canSignup, loading } = useLinkedInvitation(eventId, attendanceId, now);
  if (loading) return <SkeletonText width="50%" />;
  if (!invitation) return null;
  return (
    <InvitationAnswer
      eventId={eventId}
      invitation={invitation}
      canSignup={canSignup}
      size="sm"
      onAnswered={onAnswered}
    />
  );
}
