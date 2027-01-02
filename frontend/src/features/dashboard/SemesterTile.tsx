import { Button, Tile } from '@carbon/react';
import { Add, ArrowRight, Checkmark } from '@carbon/icons-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { PersonalDashboardStaffing, StaffingDay } from '../../api/generated/models';
import { APP_LOCALE, APP_TIME_ZONE } from '../../app/dateTime';
import { plural, shortDate } from './format';

/** How many calendar sheets the tile shows; with more, the oldest ones are only counted. */
const SHEET_LIMIT = 10;

const datePart = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(APP_LOCALE, { ...options, timeZone: APP_TIME_ZONE });
const monthFormat = datePart({ month: 'short' });
const dayFormat = datePart({ day: 'numeric' });

/** One open day of the semester as a small calendar sheet: green with a tick when done, else signed up. */
function DaySheet({ day, to }: { day: StaffingDay; to: string | null }) {
  const date = new Date(day.startsAt);
  const content = (
    <>
      <span className="db-day__month">
        {monthFormat.format(date)}
        {day.ended && <Checkmark size={16} aria-hidden />}
      </span>{' '}
      <span className="db-day__number">
        {dayFormat.format(date)}
        <span className="cds--visually-hidden">{day.ended ? ', done' : ', signed up'}</span>
      </span>
    </>
  );
  const className = `db-day${day.ended ? ' is-done' : ''}`;
  return to ? (
    <Link className={className} to={to}>
      {content}
    </Link>
  ) : (
    <span className={className}>{content}</span>
  );
}

/** A sheet for every open day of the person and a dashed one for every missing one. Without a period they are no links. */
export function DaySheets({
  days,
  missing,
  periodId,
}: {
  days: StaffingDay[];
  missing: number;
  periodId: string | null;
}) {
  const earlier = Math.max(0, days.length - SHEET_LIMIT);
  return (
    <>
      {days.length + missing > 0 && (
        <ul className="db-days" aria-label="Your open days this semester">
          {days.slice(earlier).map((day, index) => (
            <li key={`${day.openDayId}-${index}`}>
              <DaySheet day={day} to={periodId && `/open-days/${periodId}/days/${day.openDayId}`} />
            </li>
          ))}
          {Array.from({ length: missing }, (_, index) => (
            <li key={index} className="db-day is-missing" aria-hidden>
              <Add size={20} />
            </li>
          ))}
        </ul>
      )}
      {earlier > 0 && <p className="db-tile__meta">and {plural(earlier, 'earlier one')}</p>}
    </>
  );
}

/** The coloured field at the side of the tile: whether the person is done for the semester or what is missing. */
function State({ staffing, canFindOpenDays }: { staffing: PersonalDashboardStaffing; canFindOpenDays: boolean }) {
  const { status, semester } = staffing;
  const done = (text: string, more?: ReactNode) => (
    <div className="db-semester__state is-done">
      <Checkmark size={32} aria-hidden />
      <p>
        {text}
        {more}
      </p>
    </div>
  );
  switch (status) {
    case 'missing':
      return (
        <div className="db-semester__state is-missing">
          <p>
            <span className="db-semester__missing">{staffing.missing} more</span>{' '}
            {semester && `by ${shortDate(semester.signUpBy)} `}to keep your room access
          </p>
          {canFindOpenDays && (
            <Link className="db-semester__find" to="/open-days">
              Find open days
              <ArrowRight size={16} aria-hidden />
            </Link>
          )}
        </div>
      );
    case 'ready':
      return done('Ready for supervisor', <span>The Leitung takes care of it.</span>);
    case 'excused':
    case 'no_minimum':
      return (
        <div className="db-semester__state">
          <p>{status === 'excused' ? 'Excused this semester' : 'No minimum for you'}</p>
        </div>
      );
    default:
      return done(staffing.kind === 'trainee' ? 'Semester minimum reached' : 'Minimum reached');
  }
}

/** Progress towards the semester's open-day minimum (supervisors) or towards promotion (trainees). */
export function SemesterTile({
  staffing,
  canFindOpenDays,
}: {
  staffing: PersonalDashboardStaffing;
  canFindOpenDays: boolean;
}) {
  const { semester, status } = staffing;
  const trainee = staffing.kind === 'trainee';
  if (semester === null)
    return (
      <Tile className="db-tile">
        <h2 className="db-tile__eyebrow">Semester</h2>
        <p className="db-tile__meta">No open-day period is scheduled right now.</p>
        {canFindOpenDays && (
          <Button as={Link} to="/open-days" kind="ghost" size="sm" className="db-tile__ghost" renderIcon={ArrowRight}>
            Find open days
          </Button>
        )}
      </Tile>
    );
  // Supervisors: signed-up open days towards the minimum (signing up is enough). Trainees: open days staffed as
  // trainee towards promotion.
  const value = trainee ? staffing.staffedAsTrainee : staffing.staffed + staffing.booked;
  const target = trainee ? staffing.traineeThreshold : staffing.minimum;
  const days = trainee ? staffing.days.filter((day) => day.asTrainee) : staffing.days;
  const missing = Math.max(0, target - days.length);
  return (
    <Tile className="db-tile db-semester" data-guide="dashboard-semester">
      <div className="db-semester__main">
        <h2 className="db-tile__eyebrow">{semester.name}</h2>
        <p className="db-semester__count">
          {target > 0 ? `${value} of ${target}` : value}{' '}
          <span>{trainee ? 'open days as trainee' : 'open days this semester'}</span>
        </p>
        <DaySheets days={days} missing={missing} periodId={canFindOpenDays ? semester.periodId : null} />
        {trainee && status !== 'excused' && (
          <p className="db-tile__meta">Your semester minimum: {plural(staffing.minimum, 'open day')}</p>
        )}
        {staffing.minimumSource === 'exception' && status !== 'excused' && status !== 'no_minimum' && (
          <p className="db-tile__meta">Your minimum is lower because of an extra role you hold.</p>
        )}
        {status === 'fulfilled' && trainee && (
          <p className="db-tile__meta">
            After {plural(target, 'open day')} as trainee the Leitung makes you a supervisor.
          </p>
        )}
      </div>
      <State staffing={staffing} canFindOpenDays={canFindOpenDays} />
    </Tile>
  );
}
