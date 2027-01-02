import { useQuery } from '@tanstack/react-query';
import type { ComingUpItem } from '../../api/generated/models';
import { PermissionId } from '../../api/generated/models';
import { useCurrentUser } from '../auth/auth';
import { hasAnyPermission, hasPermission } from '../auth/permissions';
import { eventParticipationQueryOptions } from '../events/queries';
import { PersonAvatar } from '../users/PersonAvatar';
import { withPeople } from './format';
import { openDayOptions } from './queries';

const PICTURES = 3;

const firstName = (displayName: string) => displayName.split(' ')[0];

/** Who shares an open-day timeslot with the person, with their pictures. */
function OpenDayMates({ openDayId, timeslotId }: { openDayId: string; timeslotId?: string }) {
  const day = useQuery(openDayOptions(openDayId));
  const slot = day.data?.timeslots.find((item) => item.id === timeslotId);
  if (!slot) return null;
  const mates = slot.requirements.flatMap((place) => place.assignments ?? []).filter((mate) => !mate.isCurrentUser);
  return (
    <div className="db-mates">
      {mates.length > 0 && (
        <span className="db-mates__pictures">
          {mates.slice(0, PICTURES).map((mate) => (
            <PersonAvatar
              key={mate.id}
              personId={mate.personId}
              name={mate.displayName}
              profileImage={mate.profileImageUrl ? { downloadUrl: mate.profileImageUrl } : null}
              size="sm"
              decorative
            />
          ))}
        </span>
      )}
      <span>{withPeople(mates.map((mate) => firstName(mate.displayName)))}</span>
    </div>
  );
}

/** Who shares an event shift with the person. Events give names only, no pictures. */
function ShiftMates({ eventId, assignmentId }: { eventId: string; assignmentId: string }) {
  const event = useQuery(eventParticipationQueryOptions(eventId));
  const shiftId = event.data?.myAssignments.find((mine) => mine.assignmentId === assignmentId)?.shiftId;
  const shift = event.data?.shifts.find((item) => item.id === shiftId);
  if (!event.data?.canSeeNames || !shift) return null;
  const mates = shift.positions.flatMap((position) => position.helpers ?? []).filter((helper) => !helper.isMe);
  const names = mates.flatMap((helper) => (helper.displayName ? [firstName(helper.displayName)] : []));
  return (
    <div className="db-mates">
      <span>{withPeople(names, mates.length - names.length)}</span>
    </div>
  );
}

/** Who is there with the person at their next commitment. Shows nothing to people who may not see names. */
export function Mates({ item }: { item: ComingUpItem }) {
  const user = useCurrentUser();
  if (item.kind === 'open_day')
    return item.openDayId && hasPermission(user, PermissionId.open_daysread_assignments) ? (
      <OpenDayMates openDayId={item.openDayId} timeslotId={item.timeslotId} />
    ) : null;
  if (item.kind === 'event_registration') return null;
  const seesNames =
    hasPermission(user, 'events.read') &&
    hasAnyPermission(user, ['events.read_assignments', 'events.staffing.manage', 'events.assign']);
  return item.eventId && seesNames ? <ShiftMates eventId={item.eventId} assignmentId={item.id} /> : null;
}
