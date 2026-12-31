import { useState } from 'react';
import { Locked, Unknown, Unlocked } from '@carbon/icons-react';
import type { SupervisorRow } from '../../api/generated/models';
import { formatDate } from '../../app/dateTime';
import { DrawnPicture } from './DrawnPicture';
import { accessLabel, accessState } from './staffing';

type PictureProps = { row: SupervisorRow; withPhoto: boolean };

function Picture({ row, withPhoto, className }: PictureProps & { className: string }) {
  const [failed, setFailed] = useState(false);
  return withPhoto && row.hasProfileImage && !failed ? (
    <img
      className={className}
      src={`/api/v1/people/${row.personId}/profile-image`}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
    />
  ) : (
    <DrawnPicture className={className} personId={row.personId} />
  );
}

/** The picture beside a name: the photo if there is one and the viewer may see it, otherwise a drawn one. */
export function StaffingPicture(props: PictureProps) {
  return <Picture {...props} className="person-avatar person-avatar--sm st-avatar" />;
}

/** The same large at the top of the panel. */
export function StaffingPortrait(props: PictureProps) {
  return (
    <span className="st-portrait" aria-hidden="true">
      <Picture {...props} className="person-avatar" />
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
