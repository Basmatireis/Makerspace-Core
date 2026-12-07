import type {
  EventAttendance,
  EventMyAssignment,
  EventParticipation,
  EventParticipationPosition,
  EventParticipationShift,
} from '../../../api/generated/models';

/** One shift with the event it belongs to, for lists that mix events. */
export type ShiftRef = { event: EventParticipation; shift: EventParticipationShift };

/** Carbon data-visualisation colours: each event gets one, picked from its ID, so lists that mix events tell them apart. */
// Colours an event gets when none is chosen (Carbon categorical colours).
const ACCENTS = ['#6929c4', '#1192e8', '#005d5d', '#9f1853', '#198038', '#002d9c', '#ee538b', '#b28600', '#fa4d56'];

/** The event's chosen colour (#rrggbb), or one derived from its id when none is chosen. */
export function accentOf(id: string, color?: string | null): string {
  if (color) return color;
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return ACCENTS[hash % ACCENTS.length];
}

export const freeOf = (position: EventParticipationPosition) =>
  Math.max(0, position.requiredCount - position.filledCount);

export const shortOf = (shift: EventParticipationShift) =>
  shift.status === 'cancelled' ? 0 : shift.positions.reduce((sum, position) => sum + freeOf(position), 0);

export const endedAt = (shift: EventParticipationShift, now: number) => new Date(shift.endsAt).getTime() < now;

export const isMine = (position: EventParticipationPosition) => Boolean(position.myAssignmentId);

/** A registration members can sign up for, with the time it is for, in lists that mix events. */
export type RegistrationRef = {
  event: EventParticipation;
  attendance: EventAttendance;
  /** The programme item's name, or null for the whole event. */
  name: string | null;
  startsAt: string;
  endsAt: string;
};

/**
 * The registrations for the whole event and for programme items that have not ended. A registration for the whole
 * event takes the time of the event's programme; one for a shift is shown with the shift.
 */
export function registrationsOf(events: EventParticipation[], now: number): RegistrationRef[] {
  return events.flatMap((event) => {
    const sessions = event.sessions.filter((session) => session.status === 'scheduled');
    return event.attendance.flatMap((attendance): RegistrationRef[] => {
      if (attendance.shiftId) return [];
      if (attendance.sessionId) {
        const session = sessions.find((item) => item.id === attendance.sessionId);
        if (!session || Date.parse(session.endsAt) < now) return [];
        const name = session.name || 'Programme item';
        return [{ event, attendance, name, startsAt: session.startsAt, endsAt: session.endsAt }];
      }
      if (sessions.length === 0) return [];
      const startsAt = sessions.map((item) => item.startsAt).sort()[0];
      const endsAt = sessions.map((item) => item.endsAt).sort()[sessions.length - 1];
      return Date.parse(endsAt) < now ? [] : [{ event, attendance, name: null, startsAt, endsAt }];
    });
  });
}

export const shiftsOf = (events: EventParticipation[]): ShiftRef[] =>
  events.flatMap((event) => event.shifts.map((shift) => ({ event, shift })));

export const myAssignment = (ref: ShiftRef, position: EventParticipationPosition): EventMyAssignment | undefined =>
  ref.event.myAssignments.find((assignment) => assignment.assignmentId === position.myAssignmentId);

/** Another of my shifts at the same time, in any listed event. */
export function conflictOf(events: EventParticipation[], ref: ShiftRef): EventMyAssignment | undefined {
  const start = new Date(ref.shift.startsAt).getTime();
  const end = new Date(ref.shift.endsAt).getTime();
  return events
    .flatMap((event) => event.myAssignments)
    .find(
      (assignment) =>
        assignment.shiftId !== ref.shift.id &&
        new Date(assignment.startsAt).getTime() < end &&
        new Date(assignment.endsAt).getTime() > start,
    );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

/** A free place for the viewer in the coming days: a position they can join or a registration they can take. */
export type Offer =
  | { kind: 'shift'; at: string; ref: ShiftRef; position: EventParticipationPosition }
  | { kind: 'registration'; at: string; registration: RegistrationRef };

/**
 * The places the viewer can take that start within the next days, soonest first: one entry per joinable position of an
 * open shift, and registrations they have not taken that still have room and let them in.
 */
export function offersOf(events: EventParticipation[], now: number, days: number): Offer[] {
  const until = now + days * 86_400_000;
  const inWindow = (startsAt: string) => {
    const start = Date.parse(startsAt);
    return start > now && start <= until;
  };
  const shifts = shiftsOf(events)
    .filter(({ event, shift }) => event.canSignup && shift.status === 'open' && inWindow(shift.startsAt))
    .flatMap((ref): Offer[] => {
      if (ref.shift.positions.some(isMine)) return [];
      return ref.shift.positions
        .filter((position) => position.joinable && freeOf(position) > 0)
        .map((position) => ({ kind: 'shift', at: ref.shift.startsAt, ref, position }));
    });
  const registrations = registrationsOf(events, now)
    .filter(
      ({ event, attendance, startsAt }) =>
        event.canSignup &&
        inWindow(startsAt) &&
        !attendance.myAttendeeId &&
        !attendance.missingRoles &&
        attendance.missingTrainings.length === 0 &&
        (attendance.capacity == null || attendance.attendeeCount < attendance.capacity),
    )
    .map((registration): Offer => ({ kind: 'registration', at: registration.startsAt, registration }));
  return [...shifts, ...registrations].sort((a, b) => a.at.localeCompare(b.at));
}

/** Free places in the event's open, upcoming shifts. */
export function freePlacesOf(event: EventParticipation, now: number): number {
  return event.shifts
    .filter((shift) => shift.status === 'open' && !endedAt(shift, now))
    .reduce((sum, shift) => sum + shortOf(shift), 0);
}

/** When the event next has something on: its next programme item or shift that has not ended. */
export function nextStartOf(event: EventParticipation, now: number): { startsAt: string; endsAt: string } | null {
  const items = [...event.sessions.filter((session) => session.status === 'scheduled'), ...event.shifts]
    .filter((item) => Date.parse(item.endsAt) >= now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return items[0] ? { startsAt: items[0].startsAt, endsAt: items[0].endsAt } : null;
}
