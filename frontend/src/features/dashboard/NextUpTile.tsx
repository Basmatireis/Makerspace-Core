import { Button, InlineNotification, Tile } from '@carbon/react';
import { ArrowRight, Calendar, CalendarAdd, CheckmarkFilled, WarningAltFilled } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { joinOpenDay } from '../../api/generated/open-days/open-days';
import type { ComingUpItem, PersonalDashboardStaffing, PersonalStatistics } from '../../api/generated/models';
import { APP_LOCALE, APP_TIME_ZONE, formatTime } from '../../app/dateTime';
import { countdown, dayLabel, leavable, plural, shortDate, when } from './format';
import { LeaveButton, LeaveOpenDayModal } from './LeaveOpenDay';
import { dashboardKeys } from './queries';

/** How many commitments the "After that" list shows below the next one. */
const AFTER_LIMIT = 3;

const numberFormat = new Intl.NumberFormat(APP_LOCALE, { maximumFractionDigits: 1 });
const datePart = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(APP_LOCALE, { ...options, timeZone: APP_TIME_ZONE });
const monthFormat = datePart({ month: 'long' });
const dayFormat = datePart({ day: 'numeric' });
const weekdayFormat = datePart({ weekday: 'long' });

type Props = {
  /** Upcoming open-day duties and event shifts, chronological. */
  items: ComingUpItem[];
  staffing: PersonalDashboardStaffing;
  /** All-time open days and shifts; absent for people who may not see them. */
  statistics?: PersonalStatistics;
  now: number;
  canSignUp: boolean;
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
      <div className="db-then__row">
        <span className="db-then__day">{dayLabel(place.startsAt, now)}</span>
        <span>
          Open day · {formatTime(place.startsAt)}–{formatTime(place.endsAt)}
          <span className="db-tile__meta db-offer__kind">
            {supervisor ? `${plural(place.freePlaces, 'place')} free` : 'Learn alongside the supervisors'}
          </span>
        </span>
        <Button
          kind="tertiary"
          size="sm"
          aria-label={`Sign up as ${staffing.kind}`}
          disabled={join.isPending}
          onClick={() => join.mutate({ openDayId: place.openDayId, requirementId: place.requirementId })}
        >
          Sign up
        </Button>
      </div>
    </div>
  );
}

/** Supervisors read here that their next open day still lacks supervisors. */
function ShortStaffed({ next, staffing }: { next: ComingUpItem; staffing: PersonalDashboardStaffing }) {
  const day = staffing.nextOpenDay;
  if (staffing.kind !== 'supervisor' || next.kind !== 'open_day') return null;
  if (!day?.shortStaffed || day.openDayId !== next.openDayId) return null;
  const open = day.openSupervisorPlaces;
  return (
    <p className="db-status db-status--warning">
      <WarningAltFilled size={16} aria-hidden />
      Short-staffed: {open} more {open === 1 ? 'supervisor is' : 'supervisors are'} needed
    </p>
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

function Signed({ item, staffing }: { item: ComingUpItem; staffing: PersonalDashboardStaffing }) {
  return (
    <span className="db-signed">
      <CheckmarkFilled size={16} aria-hidden />
      {item.kind === 'open_day' ? `Signed up as ${staffing.kind}` : 'Signed up for this shift'}
    </span>
  );
}

const nameOf = (item: ComingUpItem) => (item.kind === 'open_day' ? 'Open day' : item.title);

/** Progress towards the semester's open-day minimum (supervisors) or towards promotion (trainees). */
function SemesterStatus({ staffing, canFindOpenDays }: Pick<Props, 'staffing' | 'canFindOpenDays'>) {
  const { semester, status } = staffing;
  const trainee = staffing.kind === 'trainee';
  const find = canFindOpenDays && (
    <Button as={Link} to="/open-days" kind="ghost" size="sm" className="db-semester__find" renderIcon={ArrowRight}>
      Find open days
    </Button>
  );
  if (semester === null)
    return (
      <div className="db-semester">
        <div className="db-line">
          <span className="db-tile__meta">No open-day period is scheduled right now.</span>
          {find}
        </div>
      </div>
    );
  // Supervisors: signed-up open days towards the minimum (signing up is enough). Trainees: open days staffed as
  // trainee towards promotion.
  const value = trainee ? staffing.staffedAsTrainee : staffing.staffed + staffing.booked;
  const target = trainee ? staffing.traineeThreshold : staffing.minimum;
  const state =
    status === 'missing'
      ? null
      : status === 'excused'
        ? 'Excused this semester'
        : status === 'no_minimum'
          ? 'No minimum for you'
          : status === 'ready'
            ? 'Ready for supervisor'
            : 'Minimum reached';
  const done = trainee ? staffing.staffedAsTrainee : staffing.staffed;
  const fields = Math.max(value, target);
  return (
    <div className="db-semester" data-guide="dashboard-semester">
      <span className="db-tile__eyebrow">{semester.name}</span>
      <div className="db-line">
        <p className="db-semester__count">
          {target > 0 ? `${value} of ${target}` : value}{' '}
          <span>{trainee ? 'open days as trainee' : 'open days this semester'}</span>
        </p>
        {state && <span className="db-tile__meta">{state}</span>}
      </div>
      {fields > 0 && (
        <div className="db-days" aria-hidden>
          {Array.from({ length: fields }, (_, index) => (
            <i key={index} className={index < done ? 'is-full' : index < value ? 'is-hatched' : undefined} />
          ))}
        </div>
      )}
      {(fields > 0 || trainee) && (
        <p className="db-tile__meta">
          {staffing.staffed} staffed, {staffing.booked} booked
          {trainee && status !== 'excused' ? ` · your semester minimum: ${plural(staffing.minimum, 'open day')}` : ''}
        </p>
      )}
      {staffing.minimumSource === 'exception' && status !== 'excused' && status !== 'no_minimum' && (
        <p className="db-tile__meta">Your minimum is lower because of an extra role you hold.</p>
      )}
      {status === 'ready' && (
        <p className="db-status db-status--ok">
          <CheckmarkFilled size={16} aria-hidden />
          You can become a supervisor now. The Leitung takes care of it.
        </p>
      )}
      {status === 'fulfilled' && trainee && (
        <p className="db-tile__meta">
          After {plural(target, 'open day')} as trainee the Leitung makes you a supervisor.
        </p>
      )}
      {status === 'missing' && (
        <>
          <p className="db-status db-status--warning">
            <WarningAltFilled size={16} aria-hidden />
            Sign up for {plural(staffing.missing, 'open day')} more by {shortDate(semester.signUpBy)} to keep your room
            access.
          </p>
          {find}
        </>
      )}
    </div>
  );
}

/** Open days and event shifts of all time. */
function Totals({ statistics }: { statistics: PersonalStatistics }) {
  const hours = statistics.openDayHours + statistics.eventShiftHours;
  return (
    <div className="db-totals">
      <span className="db-tile__eyebrow">In total</span>
      <dl>
        <div>
          <dt>{statistics.openDaysStaffed === 1 ? 'open day' : 'open days'}</dt>
          <dd>{statistics.openDaysStaffed}</dd>
        </div>
        <div>
          <dt>{statistics.eventShifts === 1 ? 'event shift' : 'event shifts'}</dt>
          <dd>{statistics.eventShifts}</dd>
        </div>
        <div>
          <dt>{hours === 1 ? 'hour' : 'hours'}</dt>
          <dd>{numberFormat.format(hours)}</dd>
        </div>
      </dl>
    </div>
  );
}

/**
 * Open days and shifts of people who staff them. Left: the next commitment, what follows and where help is needed.
 * Right: how far they are this semester and what they have done so far.
 */
export function NextUpTile(props: Props) {
  const { items, staffing, statistics, now, canSignUp, canFindOpenDays, canOpenEvents = false, eventOffers } = props;
  const [leaving, setLeaving] = useState<ComingUpItem | null>(null);
  const [next, ...rest] = items;
  const after = rest.slice(0, AFTER_LIMIT);
  const nextPath = next ? detailsPath(next, canFindOpenDays, canOpenEvents) : null;

  return (
    <Tile className="db-tile">
      <div className="db-shifts" data-guide="dashboard-next-up">
        <div className="db-shifts__next" data-guide="dashboard-coming-up">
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
                <p className="db-tile__meta">{when(next.startsAt, next.endsAt, now)}</p>
                <Signed item={next} staffing={staffing} />
                <ShortStaffed next={next} staffing={staffing} />
              </div>
              {leavable(next, canSignUp) && <LeaveButton item={next} now={now} onLeave={() => setLeaving(next)} />}
            </div>
          ) : (
            <div className="db-next">
              <Sheet />
              <div>
                <p className="db-tile__title">Nothing booked yet</p>
                <p className="db-tile__meta">
                  Open days and events need helpers. Free places in the next {plural(staffing.warningWindowDays, 'day')}{' '}
                  are pointed out here.
                </p>
              </div>
            </div>
          )}
          {after.length > 0 && (
            <div className="db-then">
              <p className="db-then__head">After that</p>
              <ul>
                {after.map((item) => {
                  const path = detailsPath(item, canFindOpenDays, canOpenEvents);
                  const day = dayLabel(item.startsAt, now);
                  return (
                    <li key={`${item.kind}-${item.id}`} className="db-then__row">
                      <span className="db-then__day">{path ? <Link to={path}>{day}</Link> : day}</span>
                      <span>
                        {nameOf(item)} · {formatTime(item.startsAt)}–{formatTime(item.endsAt)}
                        <Signed item={item} staffing={staffing} />
                      </span>
                      {leavable(item, canSignUp) ? (
                        <LeaveButton item={item} now={now} onLeave={() => setLeaving(item)} />
                      ) : (
                        <span />
                      )}
                    </li>
                  );
                })}
              </ul>
              {rest.length > after.length && (
                <p className="db-tile__meta">and {plural(rest.length - after.length, 'more commitment')}</p>
              )}
            </div>
          )}
          <FreePlace staffing={staffing} now={now} canSignUp={canSignUp} />
          {eventOffers}
        </div>
        <div className="db-shifts__done">
          <SemesterStatus staffing={staffing} canFindOpenDays={canFindOpenDays} />
          {statistics && <Totals statistics={statistics} />}
        </div>
      </div>
      <LeaveOpenDayModal item={leaving} now={now} onClose={() => setLeaving(null)} />
    </Tile>
  );
}
