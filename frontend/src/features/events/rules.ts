import type {
  EventAttendance,
  EventEligibilityMode,
  EventPublicSignup,
  EventRequirement,
} from '../../api/generated/models';

/**
 * Who may sign up for a position or register as an attendee, as one choice: members with a role, any member, anyone
 * with a confirmed e-mail address, or anyone without details. The API stores it as eligibility plus public signup.
 */
export type Who = 'roles' | 'members' | 'verified' | 'anonymous';

export type SignupRules = {
  who: Who;
  roleIds: string[];
  trainingIds: string[];
  /** Listed on the public page; always true for signups without an account. */
  isPublic: boolean;
};

export const WHO_OPTIONS: Array<{ id: Who; label: string; helper: string }> = [
  { id: 'roles', label: 'Members with a role', helper: 'Only members who hold one of the roles you pick.' },
  { id: 'members', label: 'Members', helper: 'Anyone with an account, signed in.' },
  {
    id: 'verified',
    label: 'Anyone with name and e-mail',
    helper: 'No account needed. They confirm their e-mail with a code and get a link to cancel.',
  },
  { id: 'anonymous', label: 'Anyone, anonymous', helper: 'No details at all, only counted. They cannot cancel later.' },
];

export const DEFAULT_RULES: SignupRules = { who: 'members', roleIds: [], trainingIds: [], isPublic: false };

export function rulesOf(value: {
  eligibilityMode: EventEligibilityMode;
  publicSignup: EventPublicSignup;
  isPublic: boolean;
  roleIds: string[];
  trainingIds: string[];
}): SignupRules {
  let who: Who = value.eligibilityMode === 'roles' ? 'roles' : 'members';
  if (value.publicSignup === 'verified') who = 'verified';
  if (value.publicSignup === 'anonymous') who = 'anonymous';
  return { who, roleIds: value.roleIds, trainingIds: value.trainingIds, isPublic: value.isPublic };
}

export const requirementRules = (requirement: EventRequirement): SignupRules =>
  rulesOf({ ...requirement, roleIds: requirement.eligibleRoleIds, trainingIds: requirement.trainingIds });

export const attendanceRules = (attendance: EventAttendance): SignupRules =>
  rulesOf({
    ...attendance,
    roleIds: attendance.roles.map((role) => role.id),
    trainingIds: attendance.trainings.map((training) => training.id),
  });

export function rulesInput(rules: SignupRules): {
  eligibilityMode: EventEligibilityMode;
  publicSignup: EventPublicSignup;
  isPublic: boolean;
  roleIds: string[];
  trainingIds: string[];
} {
  const members = rules.who === 'roles' || rules.who === 'members';
  return {
    eligibilityMode: rules.who === 'roles' ? 'roles' : 'anyone',
    publicSignup: rules.who === 'verified' || rules.who === 'anonymous' ? rules.who : 'none',
    isPublic: members ? rules.isPublic : true,
    roleIds: rules.who === 'roles' ? rules.roleIds : [],
    trainingIds: members ? rules.trainingIds : [],
  };
}

export function rulesLabel(rules: SignupRules, roleNames: (ids: string[]) => string[] = () => []): string {
  switch (rules.who) {
    case 'roles': {
      const names = roleNames(rules.roleIds);
      return names.length ? names.join(', ') : 'Members with a role';
    }
    case 'members':
      return 'Members';
    case 'verified':
      return 'Anyone (e-mail)';
    case 'anonymous':
      return 'Anyone (anonymous)';
  }
}

/** Places left, or null without a limit. */
export const placesLeft = (attendance: EventAttendance) =>
  attendance.capacity == null ? null : Math.max(0, attendance.capacity - attendance.attendeeCount);

/** Why the signed-in member cannot register, or null when they can. */
export function attendBlock(attendance: EventAttendance): string | null {
  if (attendance.missingRoles)
    return attendance.roles.length
      ? `Members with role ${attendance.roles.map((r) => r.name).join(' or ')} only`
      : 'Members with a role only';
  if (attendance.missingTrainings.length) return `Needs training: ${attendance.missingTrainings.join(', ')}`;
  if (placesLeft(attendance) === 0) return 'Full';
  return null;
}
