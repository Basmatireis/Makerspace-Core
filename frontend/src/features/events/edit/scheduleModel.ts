import type {
  EventParticipation,
  EventParticipationPosition,
  EventParticipationShift,
  EventShift,
} from '../../../api/generated/models';

/**
 * The shifts of the schedule in the helper view's shape. Organizers also see draft and cancelled shifts, which the
 * helper view leaves out; their positions take no joins.
 */
export function scheduleShifts(
  participation: EventParticipation | undefined,
  shifts: EventShift[] | undefined,
): EventParticipationShift[] {
  const joinable = new Map((participation?.shifts ?? []).map((shift) => [shift.id, shift]));
  if (!shifts) return participation?.shifts ?? [];
  return shifts.map(
    (shift) =>
      joinable.get(shift.id) ?? {
        id: shift.id,
        sessionId: shift.sessionId ?? null,
        name: shift.name,
        description: shift.description ?? null,
        startsAt: shift.startsAt,
        endsAt: shift.endsAt,
        status: shift.status,
        isPublic: shift.isPublic,
        linkedSessionStatus: shift.linkedSessionStatus ?? null,
        signupOpensAt: shift.signupOpensAt ?? null,
        signupClosesAt: shift.signupClosesAt ?? null,
        positions: shift.requirements.map((requirement): EventParticipationPosition => ({
          id: requirement.id,
          name: requirement.name,
          description: requirement.description ?? null,
          requiredCount: requirement.requiredCount,
          filledCount: requirement.filledCount,
          myAssignmentId: null,
          joinable: false,
          reason: null,
          opensAt: null,
          roleNames: [],
          trainingNames: [],
          missingTrainings: [],
          publicSignup: requirement.publicSignup,
          isPublic: requirement.isPublic,
          helpers: null,
        })),
      },
  );
}
