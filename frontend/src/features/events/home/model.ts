import type {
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
