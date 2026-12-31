import { SkeletonText } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { InvitationAnswer } from '../events/components/InvitationAnswer';
import { ownInvitations } from '../events/invitation';
import { eventParticipationQueryOptions } from '../events/queries';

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
  onAnswered: () => void;
}) {
  const query = useQuery(eventParticipationQueryOptions(eventId));
  if (query.isPending) return <SkeletonText width="50%" />;
  if (!query.data) return null;
  const invitation = ownInvitations(query.data, now).find((item) => item.attendance.id === attendanceId);
  if (!invitation) return null;
  return (
    <InvitationAnswer
      eventId={eventId}
      invitation={invitation}
      canSignup={query.data.canSignup}
      size="sm"
      onAnswered={onAnswered}
    />
  );
}
