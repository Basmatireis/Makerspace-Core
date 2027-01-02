import { Button, InlineNotification, Tile } from '@carbon/react';
import { Calendar, CalendarAdd } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { joinOpenDay } from '../../api/generated/open-days/open-days';
import type { ComingUpItem, PersonalDashboardStaffing } from '../../api/generated/models';
import { APP_LOCALE, APP_TIME_ZONE, formatTime } from '../../app/dateTime';
import { countdown, leavable, plural, shiftLabel, type LeaveRights } from './format';
import { LeaveButton, LeaveModal } from './Leave';
import { Mates } from './Mates';
import { dashboardKeys } from './queries';
import { Row } from './Row';

/** How many commitments the "After that" list shows below the next one. */
const AFTER_LIMIT = 3;

/** Detail of a registration for a whole event, in the rows only: the large entry needs no second line for it. */
const ATTENDING = 'Attending';

const datePart = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(APP_LOCALE, { ...options, timeZone: APP_TIME_ZONE });
const monthFormat = datePart({ month: 'long' });
const dayFormat = datePart({ day: 'numeric' });
const weekdayFormat = datePart({ weekday: 'long' });

type Props = {
  /** Upcoming open-day duties, event shifts and registrations, chronological. */
  items: ComingUpItem[];
  staffing: PersonalDashboardStaffing;
  now: number;
  canSignUp: boolean;
  canLeave: LeaveRights;
  canFindOpenDays: boolean;
  /** Whether the person may open the internal event page (events.read and similar). */
  canOpenEvents?: boolean;
  /** Free places in events, below the commitments. */
  eventOffers?: ReactNode;
};

/** The date of the next commitment as a sheet of a tear-off calendar; its text stands beside it. */
function Sheet({ at }: { at?: string }) {
  if (!at)
    return (
      <span className="db-sheet db-sheet--empty" aria-hidden>
        <CalendarAdd size={32} />
      </span>
    );
  const date = new Date(at);
  return (
    <span className="db-sheet" aria-hidden>
      <span className="db-sheet__month">{monthFormat.format(date)}</span>
      <span className="db-sheet__day">{dayFormat.format(date)}</span>
      <span className="db-sheet__weekday">{weekdayFormat.format(date)}</span>
    </span>
  );
}

const Hours = ({ of }: { of: { startsAt: string; endsAt: string } }) => (
  <span className="db-nowrap">
    {formatTime(of.startsAt)}–{formatTime(of.endsAt)}
  </span>
);

/** The next open day with a free place of the person's kind, with its sign-up button. */
function FreePlace({ staffing, now, canSignUp }: Pick<Props, 'staffing' | 'now' | 'canSignUp'>) {
  const client = useQueryClient();
  const join = useMutation({
    mutationFn: (place: { openDayId: string; requirementId: string }) =>
      joinOpenDay(place.openDayId, { requirementId: place.requirementId }),
    onSuccess: () => client.invalidateQueries({ queryKey: dashboardKeys.personal() }),
  });

  if (join.isError) {
    return (
      <InlineNotification
        kind="error"
        lowContrast
        hideCloseButton
        title="Could not sign you up"
        subtitle="The place may have been taken. Reload to see the current open days."
      />
    );
  }
  if (join.isSuccess) {
    return (
      <InlineNotification
        kind="success"
        lowContrast
        hideCloseButton
        title="Signed up"
        subtitle="The open day is on your list now."
      />
    );
  }

  const place = staffing.nextOpenPlace;
  if (!place || !canSignUp) return null;
  const supervisor = staffing.kind === 'supervisor';
  return (
    <div className="db-then">
      <p className="db-then__head">{supervisor ? 'Supervisor needed' : 'Trainee place free'}</p>
      <ul>
        <Row of={place} now={now} title="Open day" detail={`${plural(place.freePlaces, 'place')} free`}>
          <Button
            kind="tertiary"
            size="sm"
            aria-label={`Sign up as ${staffing.kind}`}
            disabled={join.isPending}
            onClick={() => join.mutate({ openDayId: place.openDayId, requirementId: place.requirementId })}
          >
            Sign up
          </Button>
        </Row>
      </ul>
    </div>
  );
}

/** Where the title of a commitment links to: the open day or the public event page. */
function detailsPath(item: ComingUpItem, canFindOpenDays: boolean, canOpenEvents: boolean): string | null {
  if (item.kind === 'open_day')
    return canFindOpenDays && item.periodId && item.openDayId
      ? `/open-days/${item.periodId}/days/${item.openDayId}`
      : null;
  if (canOpenEvents && item.eventId) return `/events/${item.eventId}`;
  return item.publicId ? `/events/public/${item.publicId}` : null;
}

const nameOf = (item: ComingUpItem) => (item.kind === 'open_day' ? 'Open day' : (item.eventTitle ?? item.title));

/** What the person does there: their place on an open day, their shift and position in an event, or what they attend. */
function detailOf(item: ComingUpItem): string | undefined {
  if (item.kind === 'open_day') return item.placeKind && (item.placeKind === 'supervisor' ? 'Supervisor' : 'Trainee');
  if (item.kind === 'event_registration') return item.registrationName ?? ATTENDING;
  return item.shiftName && shiftLabel(item.shiftName, item.positionName);
}

/**
 * Open days, shifts and events of people who staff open days: the next commitment with who else is there, what follows and where
 * help is needed.
 */
export function NextUpTile(props: Props) {
  const { items, staffing, now, canSignUp, canLeave, canFindOpenDays, canOpenEvents = false, eventOffers } = props;
  const [leaving, setLeaving] = useState<ComingUpItem | null>(null);
  const [next, ...rest] = items;
  const after = rest.slice(0, AFTER_LIMIT);
  const nextPath = next ? detailsPath(next, canFindOpenDays, canOpenEvents) : null;

  return (
    <Tile className="db-tile" data-guide="dashboard-next-up">
      <h2 className="db-tile__eyebrow">
        <Calendar size={16} aria-hidden />
        Next up{next ? ` · ${countdown(next.startsAt, next.endsAt, now)}` : ''}
      </h2>
      {next ? (
        <div className="db-next">
          <Sheet at={next.startsAt} />
          <div>
            <p className="db-tile__title">
              {nextPath ? (
                <Link className="db-next__link" to={nextPath}>
                  {nameOf(next)}
                </Link>
              ) : (
                nameOf(next)
              )}
            </p>
            <p className="db-next__time">
              <Hours of={next} />
              {next.kind !== 'open_day' && detailOf(next) && detailOf(next) !== ATTENDING && ` · ${detailOf(next)}`}
            </p>
            <Mates key={next.id} item={next} />
          </div>
          {leavable(next, canLeave) && <LeaveButton item={next} now={now} onLeave={() => setLeaving(next)} />}
        </div>
      ) : (
        <div className="db-next">
          <Sheet />
          <div>
            <p className="db-tile__title">Nothing booked yet</p>
            <p className="db-tile__meta">
              Open days and events need helpers. Free places in the next {plural(staffing.warningWindowDays, 'day')} are
              pointed out here.
            </p>
          </div>
        </div>
      )}
      {after.length > 0 && (
        <div className="db-then">
          <p className="db-then__head">After that</p>
          <ul>
            {after.map((item) => (
              <Row
                key={`${item.kind}-${item.id}`}
                of={item}
                now={now}
                title={nameOf(item)}
                detail={detailOf(item)}
                to={detailsPath(item, canFindOpenDays, canOpenEvents)}
              >
                {leavable(item, canLeave) && <LeaveButton item={item} now={now} onLeave={() => setLeaving(item)} />}
              </Row>
            ))}
          </ul>
          {rest.length > after.length && (
            <p className="db-tile__meta">and {plural(rest.length - after.length, 'more commitment')}</p>
          )}
        </div>
      )}
      <FreePlace staffing={staffing} now={now} canSignUp={canSignUp} />
      {eventOffers}
      <LeaveModal item={leaving} now={now} onClose={() => setLeaving(null)} />
    </Tile>
  );
}
