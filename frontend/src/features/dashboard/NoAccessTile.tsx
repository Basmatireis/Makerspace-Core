import { Button, Tile } from '@carbon/react';
import { ArrowRight, CheckmarkFilled, Document, Locked, UserAvatar } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import type { PersonalDashboardStaffing, RoomAccessConditionId, StaffingRoomAccess } from '../../api/generated/models';
import { APP_LOCALE, APP_TIME_ZONE } from '../../app/dateTime';
import { plural } from './format';
import { DaySheets } from './SemesterTile';

const sinceFormat = new Intl.DateTimeFormat(APP_LOCALE, {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: APP_TIME_ZONE,
});

/**
 * Says in large that somebody of the team is recorded as having no room access and, beside it, what they need to get
 * it back. `access` is absent when it could not be loaded: then the tile only says that there is none.
 */
export function NoAccessTile({
  staffing,
  access,
  canFindOpenDays,
}: {
  staffing: PersonalDashboardStaffing;
  access: StaffingRoomAccess | undefined;
  canFindOpenDays: boolean;
}) {
  const unmet = (id: RoomAccessConditionId) => access?.conditions.some((item) => item.id === id && !item.met) ?? false;
  const countsOpenDays = access?.conditions.some((item) => item.id === 'open_days') ?? false;
  const value = staffing.staffed + staffing.booked;
  const { missing } = staffing;
  return (
    <Tile className="db-tile db-access" aria-labelledby="db-access-title">
      <div className="db-access__state">
        <Locked size={32} aria-hidden />
        <div>
          <h2 id="db-access-title">You have no room access right now</h2>
          {access?.since && <p>Since {sinceFormat.format(new Date(access.since))}</p>}
        </div>
      </div>
      <div className="db-access__way" data-guide="dashboard-semester">
        {access && <p className="db-tile__eyebrow">To get it back</p>}
        {countsOpenDays && staffing.minimum > 0 && (
          <p className="db-semester__count">
            {value} of {staffing.minimum} <span>open days this semester</span>
          </p>
        )}
        {countsOpenDays && (
          <DaySheets
            days={staffing.days}
            missing={missing}
            periodId={canFindOpenDays ? (staffing.semester?.periodId ?? null) : null}
          />
        )}
        {unmet('open_days') && (
          <p className="db-tile__meta">
            Sign up for {plural(missing, value > 0 ? 'more open day' : 'open day')}. Then the Leitung can give you
            access again.
          </p>
        )}
        {unmet('membership') && (
          <p className="db-tile__meta">Trainees get room access once the Leitung makes them supervisors.</p>
        )}
        {unmet('lab_rules') && (
          <div className="db-access__step">
            <Document size={20} aria-hidden />
            <span>Lab Rules not confirmed yet</span>
            <Button as={Link} to="/lab-rules/confirm" kind="tertiary" size="sm">
              Read and confirm
            </Button>
          </div>
        )}
        {unmet('profile_photo') && (
          <div className="db-access__step">
            <UserAvatar size={20} aria-hidden />
            <span>No profile picture yet</span>
            <Button as={Link} to="/profile" kind="tertiary" size="sm">
              Add a picture
            </Button>
          </div>
        )}
        {access?.earned && (
          <p className="db-status db-status--ok">
            <CheckmarkFilled size={16} aria-hidden />
            You will receive access by the end of the week. If you need it sooner, contact us directly.
          </p>
        )}
        {canFindOpenDays && (
          <Button
            as={Link}
            to="/open-days"
            kind={unmet('open_days') ? 'primary' : 'tertiary'}
            renderIcon={ArrowRight}
            className="db-access__find"
          >
            Find open days
          </Button>
        )}
      </div>
    </Tile>
  );
}
