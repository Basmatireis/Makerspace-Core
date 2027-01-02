import { Calendar } from '@carbon/icons-react';
import { Button, Tile } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AttendButton } from '../events/components/AttendButton';
import { offersOf, type Offer } from '../events/home/model';
import { useJoinLeave } from '../events/home/useJoinLeave';
import { upcomingParticipationQueryOptions } from '../events/queries';
import { plural, shiftLabel } from './format';
import { Row } from './Row';

/** How many free event places the tile lists. */
const LIMIT = 4;

/** The event, when it is and what the place is. */
function describe(offer: Offer) {
  if (offer.kind === 'registration') {
    const { registration } = offer;
    return { event: registration.event, of: registration, detail: registration.name ?? 'Attend the event' };
  }
  const { ref, position } = offer;
  return { event: ref.event, of: ref.shift, detail: shiftLabel(ref.shift.name, position.name) };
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
          const { event, of, detail } = describe(offer);
          const key =
            offer.kind === 'shift' ? `${offer.ref.shift.id}:${offer.position.id}` : offer.registration.attendance.id;
          return (
            <Row key={key} of={of} now={now} title={event.eventName} detail={detail} to={`/events/${event.eventId}`}>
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
                  eventId={event.eventId}
                  attendance={offer.registration.attendance}
                  canSignup={offer.registration.event.canSignup}
                />
              )}
            </Row>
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
