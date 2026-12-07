import { Calendar } from '@carbon/icons-react';
import { Button, Tile } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { formatTime } from '../../app/dateTime';
import { AttendButton } from '../events/components/AttendButton';
import { offersOf, type Offer } from '../events/home/model';
import { useJoinLeave } from '../events/home/useJoinLeave';
import { upcomingParticipationQueryOptions } from '../events/queries';
import { dayLabel, plural } from './format';

/** How many free event places the tile lists. */
const LIMIT = 4;

const time = (offer: Offer) => {
  const { startsAt, endsAt } = offer.kind === 'shift' ? offer.ref.shift : offer.registration;
  return `${formatTime(startsAt)}–${formatTime(endsAt)}`;
};

function title(offer: Offer): string {
  if (offer.kind === 'registration')
    return `${offer.registration.event.eventName} · ${offer.registration.name ?? 'Attend the event'}`;
  const { ref, position } = offer;
  const shift = position.name === ref.shift.name ? ref.shift.name : `${ref.shift.name}, ${position.name}`;
  return `${ref.event.eventName} · ${shift}`;
}

/**
 * Free places in events within the next days, for the Next up tile: each with its own Join or Register button, so
 * taking one is a single click from the dashboard. Shows nothing when there is none.
 */
export default function EventOffers({ now, days, tile = false }: { now: number; days: number; tile?: boolean }) {
  const upcoming = useQuery(upcomingParticipationQueryOptions());
  const { join, pending } = useJoinLeave();
  const offers = offersOf(upcoming.data?.items ?? [], now, days);
  if (offers.length === 0) return null;
  const shown = offers.slice(0, LIMIT);
  const list = (
    <div className="db-then" data-guide="dashboard-event-offers">
      <p className="db-then__head">Free places in events, next {plural(days, 'day')}</p>
      <ul>
        {shown.map((offer) => {
          const eventId = offer.kind === 'shift' ? offer.ref.event.eventId : offer.registration.event.eventId;
          const key =
            offer.kind === 'shift' ? `${offer.ref.shift.id}:${offer.position.id}` : offer.registration.attendance.id;
          return (
            <li key={key} className="db-then__row">
              <span className="db-then__day">
                <Link to={`/events/${eventId}`}>{dayLabel(offer.at, now)}</Link>
              </span>
              <span>
                {title(offer)} · {time(offer)}
                <span className="db-tile__meta db-offer__kind">
                  {offer.kind === 'shift'
                    ? plural(offer.position.requiredCount - offer.position.filledCount, 'place') + ' free'
                    : 'Registration'}
                </span>
              </span>
              {offer.kind === 'shift' ? (
                <Button
                  kind="tertiary"
                  size="sm"
                  disabled={pending}
                  onClick={() => join.mutate({ ref: offer.ref, position: offer.position })}
                >
                  Join
                </Button>
              ) : (
                <AttendButton
                  eventId={eventId}
                  attendance={offer.registration.attendance}
                  canSignup={offer.registration.event.canSignup}
                />
              )}
            </li>
          );
        })}
      </ul>
      {offers.length > shown.length && (
        <Button as={Link} to="/events" kind="ghost" size="sm">
          {plural(offers.length - shown.length, 'more free place')} in events
        </Button>
      )}
    </div>
  );
  return tile ? (
    <Tile className="db-tile">
      <span className="db-tile__eyebrow">
        <Calendar size={16} aria-hidden />
        Events
      </span>
      {list}
    </Tile>
  ) : (
    list
  );
}
