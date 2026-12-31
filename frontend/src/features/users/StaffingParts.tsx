import { useState } from 'react';
import { Locked, Unknown, Unlocked } from '@carbon/icons-react';
import type { SupervisorRow } from '../../api/generated/models';
import { formatDate } from '../../app/dateTime';
import { initialsOf } from '../opendays/model/people';
import { accessLabel, accessState } from './staffing';

export function InitialsAvatar({ name }: { name: string }) {
  return (
    <span className="st-avatar" aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
}

/** The person large at the top of the panel: the photo if the viewer may see it, otherwise the initials. */
export function StaffingPortrait({ row, withPhoto }: { row: SupervisorRow; withPhoto: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="st-portrait" aria-hidden="true">
      {withPhoto && row.hasProfileImage && !failed ? (
        <img src={`/api/v1/people/${row.personId}/profile-image`} alt="" onError={() => setFailed(true)} />
      ) : (
        <span>{initialsOf(row.name)}</span>
      )}
    </span>
  );
}

const ACCESS_ICONS = { yes: Unlocked, no: Locked, unknown: Unknown };

export function AccessIcon({ row }: { row: SupervisorRow }) {
  const Icon = ACCESS_ICONS[accessState(row)];
  return <Icon aria-hidden="true" />;
}

/** The access recorded by hand, with the date it was recorded. */
export function AccessLabel({ row }: { row: SupervisorRow }) {
  return (
    <span className={`st-access st-access--${accessState(row)}`}>
      <AccessIcon row={row} />
      <span>
        {accessLabel(row)}
        {row.roomAccess.since && <small>since {formatDate(row.roomAccess.since)}</small>}
      </span>
    </span>
  );
}

/** One mark per open day of the minimum: staffed, signed up or missing. The text beside it says the same. */
export function DayPips({ row }: { row: SupervisorRow }) {
  const signedUp = row.staffed + row.booked;
  // More open days than the minimum are rare; twelve marks keep the column narrow.
  const total = Math.min(12, Math.max(row.minimum, signedUp));
  return (
    <span className="st-pips" aria-hidden="true">
      {Array.from({ length: total }, (_, index) => (
        <i key={index} className={index < row.staffed ? 'is-staffed' : index < signedUp ? 'is-booked' : undefined} />
      ))}
    </span>
  );
}
