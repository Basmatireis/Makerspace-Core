import { useQuery } from '@tanstack/react-query';
import type { Membership, OpenDay, Person, Visit } from '../../api/generated/models';
import { dateInAppTimeZone, formatTime } from '../../app/dateTime';
import { hasPermission, PermissionId } from '../auth/permissions';
import type { useCurrentUser } from '../auth/auth';
import { periodsQueryOptions, scheduleQueryOptions } from '../opendays/queries';

/** Somebody the page lists: here right now, expected for today's open day, or found by the search. */
export type Attendee = {
  personId: string;
  name: string;
  membership?: Membership;
  imageUrl?: string;
  /** Their times at today's open day. */
  duty?: string;
  visit?: Visit;
};

const membershipLabels: Record<Membership, string> = {
  supervisor: 'Supervisor',
  trainee: 'Trainee',
  visitor: 'Visitor',
};

export const roleText = (person: Attendee) => (person.membership ? membershipLabels[person.membership] : '');

export const isTeam = (person: Attendee) =>
  person.duty !== undefined || person.membership === 'supervisor' || person.membership === 'trainee';

const range = (startsAt: string, endsAt: string) => `${formatTime(startsAt)}–${formatTime(endsAt)}`;

/** Everyone signed up for the day, each with the time from their first to their last timeslot. */
export function teamOf(day: OpenDay): Attendee[] {
  const team = new Map<string, Attendee & { from: string; to: string }>();
  for (const slot of day.timeslots) {
    for (const requirement of slot.requirements) {
      for (const assignment of requirement.assignments ?? []) {
        const known = team.get(assignment.personId);
        const from = known && known.from < slot.startsAt ? known.from : slot.startsAt;
        const to = known && known.to > slot.endsAt ? known.to : slot.endsAt;
        team.set(assignment.personId, {
          personId: assignment.personId,
          name: assignment.displayName,
          membership: requirement.kind === 'trainee' ? 'trainee' : 'supervisor',
          imageUrl: assignment.profileImageUrl ?? undefined,
          from,
          to,
        });
      }
    }
  }
  return [...team.values()]
    .sort((a, b) => a.from.localeCompare(b.from) || a.name.localeCompare(b.name))
    .map(({ from, to, ...person }) => ({ ...person, duty: range(from, to) }));
}

/** The people of today's open day followed by team members who checked in without being signed up. */
export function mergeTeam(expected: Attendee[], here: Attendee[]): Attendee[] {
  const visits = new Map(here.map((person) => [person.personId, person]));
  const expectedIds = new Set(expected.map((person) => person.personId));
  return [
    ...expected.map((person) => ({ ...person, visit: visits.get(person.personId)?.visit })),
    ...here.filter((person) => isTeam(person) && !expectedIds.has(person.personId)),
  ];
}

export function membershipOf(person: Person): Membership | undefined {
  const key = person.roles.find((role) => role.systemKey && role.systemKey !== 'master')?.systemKey;
  return key as Membership | undefined;
}

/** Today's open day and the next one after it, for people who may see the open days. */
export function useTodaysOpenDay(user: ReturnType<typeof useCurrentUser>, now: number) {
  const today = dateInAppTimeZone(new Date(now));
  const mayRead = hasPermission(user, PermissionId.open_daysread);
  const periods = useQuery({ ...periodsQueryOptions(), enabled: mayRead });
  const period = periods.data?.items.find(
    (item) => item.status !== 'draft' && item.startsOn <= today && item.endsOn >= today,
  );
  const schedule = useQuery({ ...scheduleQueryOptions(period?.id ?? ''), enabled: mayRead && Boolean(period) });
  const days = (schedule.data?.items ?? [])
    .filter((day) => day.status === 'scheduled')
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const day = days.find((item) => dateInAppTimeZone(item.startsAt) === today);
  return {
    day,
    next: days.find((item) => item !== day && new Date(item.startsAt).getTime() > now),
    team: day ? teamOf(day) : [],
  };
}
