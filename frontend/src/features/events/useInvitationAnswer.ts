import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  cancelEventAttendee,
  declineEventInvitation,
  registerForEventAttendance,
} from '../../api/generated/events/events';
import { eventMutationMessage } from './errors';
import { ownInvitations, type OwnInvitation } from './invitation';
import { eventParticipationQueryOptions, invalidateEvents } from './queries';
import { placesLeft } from './rules';

/** The signed-in member's invitation behind the link of a notification; no `invitation` once it was withdrawn. */
export function useLinkedInvitation(eventId: string, attendanceId: string, now: number) {
  const query = useQuery(eventParticipationQueryOptions(eventId));
  const invitation =
    query.data && ownInvitations(query.data, now).find(({ attendance }) => attendance.id === attendanceId);
  return {
    invitation,
    canSignup: query.data?.canSignup ?? false,
    // What is cached may be older than the invitation.
    loading: !invitation && query.isFetching,
  };
}

/**
 * Where an invitation stands and how to answer it. Accepting registers the member, declining after that gives the
 * place back.
 */
export function useInvitationAnswer({
  eventId,
  invitation: { attendance, closed },
  canSignup,
  onAnswered,
}: {
  eventId: string;
  invitation: OwnInvitation;
  canSignup: boolean;
  onAnswered?: (accepted: boolean) => void;
}) {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (accept: boolean): Promise<void> => {
      if (accept) await registerForEventAttendance(eventId, attendance.id);
      else if (attendance.myAttendeeId) await cancelEventAttendee(eventId, attendance.myAttendeeId);
      else await declineEventInvitation(eventId, attendance.id);
    },
    onSuccess: (_, accept) => onAnswered?.(accept),
    // After a refusal too: the place may be gone or the invitation answered elsewhere.
    onSettled: () => invalidateEvents(client),
  });
  const accepted = Boolean(attendance.myAttendeeId);
  const declined = !accepted && attendance.invitation === 'declined';
  const full = !accepted && placesLeft(attendance) === 0;
  return {
    accepted,
    declined,
    full,
    canAccept: !closed && !accepted && !full && canSignup,
    canDecline: !closed && !declined,
    pending: mutation.isPending,
    error: mutation.isError ? eventMutationMessage(mutation.error) : null,
    answer: (accept: boolean) => mutation.mutate(accept),
  };
}
