import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { LoadingSkeleton } from '../../../app/LoadingSkeleton';
import { dateOf, longDate } from '../../opendays/model/dates';
import { fmtRange } from '../format';
import { DateBlock } from '../home/parts';
import { ownInvitations } from '../invitation';
import { eventParticipationQueryOptions } from '../queries';
import { InvitationAnswer } from './InvitationAnswer';

/** A recurring event can invite to many dates; the schedule below offers the answer for the later ones too. */
const MAX_SHOWN = 3;

/**
 * The signed-in member's invitations on top of the event, so that whoever comes from the notification or the e-mail
 * sees at once what is asked: the one the link points to first, then the ones still without an answer. An invitation
 * answered here stays with its answer until the page is left.
 */
export function InvitationBanner({
  eventId,
  eventName,
  linked,
  now,
}: {
  eventId: string;
  eventName: string;
  /** The registration the link points to. */
  linked: string | null;
  now: number;
}) {
  const query = useQuery(eventParticipationQueryOptions(eventId));
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  if (query.isPending) return linked ? <LoadingSkeleton label="Loading invitation" /> : null;
  if (!query.data) return null;
  const all = ownInvitations(query.data, now);
  const shown = [
    ...all.filter(({ attendance }) => attendance.id === linked),
    ...all.filter(
      ({ attendance, closed }) =>
        attendance.id !== linked && (answered.has(attendance.id) || (attendance.invitation === 'pending' && !closed)),
    ),
  ];
  if (shown.length === 0) return null;
  const more = shown.length - MAX_SHOWN;
  return (
    <section className="evl-invites" aria-label="Your invitations">
      {shown.slice(0, MAX_SHOWN).map((invitation) => {
        const { attendance, item, startsAt, endsAt } = invitation;
        const open = attendance.invitation === 'pending' && !invitation.closed;
        return (
          <div key={attendance.id} className="evl-invite">
            <DateBlock instant={startsAt} />
            <div className="evl-invite__text">
              <h2>{open ? `You're invited: ${item ?? eventName}` : (item ?? eventName)}</h2>
              {startsAt && endsAt && (
                <p>
                  {longDate(dateOf(startsAt))}, {fmtRange(startsAt, endsAt)}
                  {open && '. Are you coming?'}
                </p>
              )}
            </div>
            <InvitationAnswer
              eventId={eventId}
              invitation={invitation}
              canSignup={query.data.canSignup}
              onAnswered={() => setAnswered((current) => new Set(current).add(attendance.id))}
            />
          </div>
        );
      })}
      {more > 0 && (
        <p className="ev-secondary">
          {more === 1 ? 'One more invitation waits' : `${more} more invitations wait`} for your answer in the schedule.
        </p>
      )}
    </section>
  );
}
