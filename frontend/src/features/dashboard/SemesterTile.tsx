import { Button, Tile } from '@carbon/react';
import { ArrowRight, CheckmarkFilled, WarningAltFilled } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import type { PersonalDashboardStaffing } from '../../api/generated/models';
import { plural, shortDate } from './format';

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
  const find = canFindOpenDays && (
    <Button as={Link} to="/open-days" kind="ghost" size="sm" className="db-semester__find" renderIcon={ArrowRight}>
      Find open days
    </Button>
  );
  if (semester === null)
    return (
      <Tile className="db-tile">
        <h2 className="db-tile__eyebrow">Semester</h2>
        <p className="db-tile__meta">No open-day period is scheduled right now.</p>
        {find}
      </Tile>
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
    <Tile className="db-tile" data-guide="dashboard-semester">
      <h2 className="db-tile__eyebrow">{semester.name}</h2>
      <div className="db-line">
        <p className="db-semester__count">
          {target > 0 ? `${value} of ${target}` : value}{' '}
          <span>{trainee ? 'open days as trainee' : 'open days this semester'}</span>
        </p>
        {state && <span className="db-tile__meta">{state}</span>}
      </div>
      {fields > 0 && (
        <div className="db-days" role="img" aria-label={`${staffing.staffed} staffed, ${staffing.booked} booked`}>
          {Array.from({ length: fields }, (_, index) => (
            <i key={index} className={index < done ? 'is-full' : index < value ? 'is-hatched' : undefined} />
          ))}
        </div>
      )}
      {trainee && status !== 'excused' && (
        <p className="db-tile__meta">Your semester minimum: {plural(staffing.minimum, 'open day')}</p>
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
    </Tile>
  );
}
