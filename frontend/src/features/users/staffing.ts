import type {
  RoomAccessConditionId,
  RoomAccessOpenDays,
  StaffingStatus,
  SupervisorRow,
} from '../../api/generated/models';
import { formatDate, formatTime } from '../../app/dateTime';
import { plural } from '../dashboard/format';

/** The people table's filter categories; each maps to a list of chosen option ids. */
export type FilterKey = 'todo' | 'access' | 'membership' | 'extra' | 'days' | 'training' | 'labRules';
export type StaffingFilterValues = Partial<Record<FilterKey, string[]>>;

export type FilterOption = { id: string; label: string };
export type FilterDef = { key: FilterKey; label: string; options: FilterOption[] };

/** What is waiting for someone: room access to give or take away, or a trainee to make supervisor. */
export type TodoKind = 'give' | 'take' | 'ready';

export const TODO_OPTIONS: Array<{ id: TodoKind; label: string }> = [
  { id: 'give', label: 'Give room access' },
  { id: 'take', label: 'Take room access away' },
  { id: 'ready', label: 'Ready for supervisor' },
];

export const isTodo = (row: SupervisorRow, kind: TodoKind) =>
  kind === 'ready' ? row.status === 'ready' : row.roomAccess.todo === kind;

export type AccessState = 'yes' | 'no' | 'unknown';

export const ACCESS_OPTIONS: Array<{ id: AccessState; label: string }> = [
  { id: 'yes', label: 'Has access' },
  { id: 'no', label: 'No access' },
  { id: 'unknown', label: 'Not recorded' },
];

export function accessState(row: SupervisorRow): AccessState {
  if (row.roomAccess.hasAccess === null) return 'unknown';
  return row.roomAccess.hasAccess ? 'yes' : 'no';
}

export const accessLabel = (row: SupervisorRow) =>
  ACCESS_OPTIONS.find((option) => option.id === accessState(row))?.label ?? '';

export type Condition = { id: RoomAccessConditionId; label: string; met: boolean; detail: string };

const CONDITION_LABELS: Record<RoomAccessConditionId, string> = {
  membership: 'System role',
  open_days: 'Open days',
  lab_rules: 'Lab rules',
  profile_photo: 'Profile photo',
};

function openDaysText(openDays: RoomAccessOpenDays): string {
  if (openDays.excused) return 'Excused';
  if (openDays.minimum === 0) return 'No minimum';
  return `${openDays.signedUp} of ${openDays.minimum}`;
}

function conditionDetail(row: SupervisorRow, id: RoomAccessConditionId, met: boolean): string {
  if (id === 'membership') return membershipLabel(row.membership);
  if (id === 'open_days') return row.roomAccess.openDays ? openDaysText(row.roomAccess.openDays) : '';
  if (id === 'lab_rules') return labRulesLabel(row);
  return met ? 'Uploaded' : 'Missing';
}

/** What the person needs for room access, with what they have. */
export const accessConditions = (row: SupervisorRow): Condition[] =>
  row.roomAccess.conditions.map(({ id, met }) => ({
    id,
    met,
    label: CONDITION_LABELS[id],
    detail: conditionDetail(row, id, met),
  }));

function unmetText(row: SupervisorRow, condition: Condition): string {
  if (condition.id === 'membership') return `${membershipLabel(row.membership)}s get no access`;
  if (condition.id === 'open_days') return `${condition.detail} open days`;
  if (condition.id === 'lab_rules') return 'Lab rules not confirmed';
  return 'No profile photo';
}

/** Why the person is on a to-do list, in a few words. */
export function todoReason(row: SupervisorRow, kind: TodoKind): string {
  if (kind === 'ready') return `${plural(row.staffedAsTrainee, 'open day')} as trainee`;
  const { openDays, missedSemester } = row.roomAccess;
  if (kind === 'give') {
    if (!openDays || !row.roomAccess.conditions.some((item) => item.id === 'open_days')) return 'Everything fulfilled';
    const text = openDaysText(openDays);
    return openDays.excused || openDays.minimum === 0 ? text : `${text} open days`;
  }
  if (missedSemester)
    return `${missedSemester.signedUp} of ${missedSemester.minimum} open days in ${missedSemester.semester}`;
  return accessConditions(row)
    .filter((condition) => !condition.met)
    .map((condition) => unmetText(row, condition))
    .join(', ');
}

/** How the recorded access compares with what the person has earned, for the detail panel. */
export function accessVerdict(row: SupervisorRow): string {
  const { hasAccess, earned, todo } = row.roomAccess;
  if (hasAccess === null) return 'Has access right now?';
  if (todo === 'give') return 'Earned, can be given';
  if (todo === 'take') return 'No longer earned';
  if (earned) return 'Earned';
  return hasAccess ? 'Keeps it until the sign-up deadline' : 'Not earned yet';
}

/** Most urgent first. */
export const STATUS_OPTIONS: Array<{ id: StaffingStatus; label: string }> = [
  { id: 'missing', label: 'Below minimum' },
  { id: 'ready', label: 'Ready for supervisor' },
  { id: 'fulfilled', label: 'Minimum reached' },
  { id: 'excused', label: 'Excused' },
  { id: 'no_minimum', label: 'No minimum' },
];

export const MEMBERSHIP_OPTIONS: FilterOption[] = [
  { id: 'supervisor', label: 'Supervisor' },
  { id: 'trainee', label: 'Trainee' },
  { id: 'visitor', label: 'Visitor' },
];

export const NO_EXTRA_ROLE = '__none__';
export const NO_TRAINING = '__none__';

const DAYS_OPTIONS: FilterOption[] = [
  { id: 'missing', label: 'Below minimum' },
  { id: 'reached', label: 'Minimum reached' },
  { id: 'excused', label: 'Excused' },
  { id: 'next', label: 'Signed up for an upcoming open day' },
  { id: 'idle', label: 'Nothing coming up' },
];

function daysMatch(row: SupervisorRow, value: string): boolean {
  if (value === 'missing') return row.missing > 0;
  if (value === 'reached') return row.membership !== 'visitor' && row.missing === 0;
  if (value === 'excused') return row.excused;
  return (value === 'next') === (row.nextAssignment !== null);
}

const LAB_RULES_OPTIONS: FilterOption[] = [
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'not_confirmed', label: 'Not confirmed' },
  { id: 'not_required', label: 'Not required' },
];

/** Groups the four Lab Rules states of the API into what a supervisor cares about. */
export function labRulesGroup(row: SupervisorRow): 'confirmed' | 'not_confirmed' | 'not_required' {
  if (row.laborordnungState === 'current') return 'confirmed';
  if (row.laborordnungState === 'outdated') return 'not_confirmed';
  return 'not_required';
}

export function labRulesLabel(row: SupervisorRow): string {
  return LAB_RULES_OPTIONS.find((option) => option.id === labRulesGroup(row))?.label ?? '';
}

export const membershipLabel = (membership: string) =>
  MEMBERSHIP_OPTIONS.find((option) => option.id === membership)?.label ?? membership;

export const statusLabel = (status: StaffingStatus) =>
  STATUS_OPTIONS.find((option) => option.id === status)?.label ?? status;

/** The filter definitions for the loaded rows; the extra-role options are the roles people actually hold. */
export function filterDefs(rows: SupervisorRow[]): FilterDef[] {
  const extraRoles = [...new Set(rows.flatMap((row) => row.extraRoles))].sort((a, b) => a.localeCompare(b));
  const competencies = new Map(rows.flatMap((row) => row.competencies).map((item) => [item.id, item.label]));
  return [
    { key: 'todo', label: 'To do', options: TODO_OPTIONS },
    { key: 'access', label: 'Room access', options: ACCESS_OPTIONS },
    { key: 'membership', label: 'System role', options: MEMBERSHIP_OPTIONS },
    { key: 'days', label: 'Open days', options: DAYS_OPTIONS },
    {
      key: 'extra',
      label: 'Extra role',
      options: [
        ...extraRoles.map((role) => ({ id: role, label: role })),
        { id: NO_EXTRA_ROLE, label: 'No extra role' },
      ],
    },
    {
      key: 'training',
      label: 'Training',
      options: [
        ...[...competencies].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label)),
        { id: NO_TRAINING, label: 'No training' },
      ],
    },
    { key: 'labRules', label: 'Lab rules', options: LAB_RULES_OPTIONS },
  ];
}

export function activeFilterCount(filters: StaffingFilterValues): number {
  return Object.values(filters).reduce((total, values) => total + (values?.length ?? 0), 0);
}

/** The text the search matches: what the table shows for the person. */
export function rowSearchText(row: SupervisorRow): string {
  return [
    row.name,
    membershipLabel(row.membership),
    ...row.extraRoles,
    ...row.workingGroups,
    ...row.competencies.map((item) => item.label),
    accessLabel(row),
    statusLabel(row.status),
    labRulesLabel(row),
  ]
    .join(' ')
    .toLocaleLowerCase();
}

export function filterRows(rows: SupervisorRow[], search: string, filters: StaffingFilterValues): SupervisorRow[] {
  const query = search.trim().toLocaleLowerCase();
  const chosen = (key: FilterKey, test: (value: string) => boolean) => {
    const values = filters[key];
    return !values?.length || values.some(test);
  };
  return rows.filter(
    (row) =>
      (!query || rowSearchText(row).includes(query)) &&
      chosen('todo', (value) => isTodo(row, value as TodoKind)) &&
      chosen('access', (value) => accessState(row) === value) &&
      chosen('membership', (value) => row.membership === value) &&
      chosen('days', (value) => daysMatch(row, value)) &&
      chosen('extra', (value) =>
        value === NO_EXTRA_ROLE ? row.extraRoles.length === 0 : row.extraRoles.includes(value),
      ) &&
      chosen('training', (value) =>
        value === NO_TRAINING ? row.competencies.length === 0 : row.competencies.some((item) => item.id === value),
      ) &&
      chosen('labRules', (value) => labRulesGroup(row) === value),
  );
}

/** A to-do filter with nobody left is dropped, so finishing a list does not leave an empty table. */
export function dropDoneTodos(filters: StaffingFilterValues, rows: SupervisorRow[]): StaffingFilterValues {
  if (!filters.todo?.length) return filters;
  return { ...filters, todo: filters.todo.filter((kind) => rows.some((row) => isTodo(row, kind as TodoKind))) };
}

export type SortKey = 'name' | 'access' | 'progress' | 'next';
export type SortState = { key: SortKey; direction: 'asc' | 'desc' } | null;

const nextTime = (row: SupervisorRow) => (row.nextAssignment ? new Date(row.nextAssignment.startsAt).getTime() : null);
const ACCESS_RANK: Record<AccessState, number> = { yes: 0, no: 1, unknown: 2 };

const compareName = (a: SupervisorRow, b: SupervisorRow) => a.name.localeCompare(b.name);
const accessTodo = (row: SupervisorRow) => (row.roomAccess.todo === 'none' ? 1 : 0);

const COMPARATORS: Record<SortKey, (a: SupervisorRow, b: SupervisorRow) => number> = {
  name: compareName,
  access: (a, b) => ACCESS_RANK[accessState(a)] - ACCESS_RANK[accessState(b)],
  // Distance to the minimum: the furthest behind sort first when ascending.
  progress: (a, b) => a.staffed + a.booked - a.minimum - (b.staffed + b.booked - b.minimum),
  next: () => 0,
};

/** Sorts a copy. Without a chosen column, people whose access does not match what they earned come first. */
export function sortRows(rows: SupervisorRow[], sort: SortState): SupervisorRow[] {
  const copy = [...rows];
  if (!sort) return copy.sort((a, b) => accessTodo(a) - accessTodo(b) || compareName(a, b));
  const direction = sort.direction === 'asc' ? 1 : -1;
  return copy.sort((a, b) => {
    if (sort.key === 'next') {
      // People with nothing coming up always sort last, whatever the direction.
      const left = nextTime(a);
      const right = nextTime(b);
      if (left === null || right === null)
        return (left === null ? 1 : 0) - (right === null ? 1 : 0) || compareName(a, b);
      return (left - right) * direction || compareName(a, b);
    }
    return COMPARATORS[sort.key](a, b) * direction || compareName(a, b);
  });
}

export function nextOpenDayText(row: SupervisorRow): string {
  return row.nextAssignment
    ? `${formatDate(row.nextAssignment.startsAt)} ${formatTime(row.nextAssignment.startsAt)}`
    : '';
}

export function semesterText(row: SupervisorRow): string {
  return `${row.staffed + row.booked} of ${row.minimum}`;
}

/** The open days of the shown semester against the minimum, as the table prints them. */
export function daysText(row: SupervisorRow): string {
  if (row.membership === 'visitor') return '–';
  if (row.excused) return 'Excused';
  return row.minimum === 0 ? `${row.staffed + row.booked}, no minimum` : semesterText(row);
}

/** The same in words, for beside the bar of the detail panel. */
export function daysProgressText(row: SupervisorRow): string {
  if (row.membership === 'visitor') return '';
  if (row.excused) return 'Excused';
  return row.minimum === 0 ? 'No minimum' : `${semesterText(row)} open days`;
}

/** Where a person's minimum comes from, in words. */
export function minimumSourceText(row: SupervisorRow): string {
  if (row.minimumSource === 'excused') return 'Excused';
  if (row.minimumSource === 'exception') return `Exception for ${row.minimumExceptionRole ?? 'an extra role'}`;
  return `${membershipLabel(row.membership)} minimum`;
}

const CSV_COLUMNS: Array<{ header: string; value: (row: SupervisorRow) => string }> = [
  { header: 'Name', value: (row) => row.name },
  { header: 'System role', value: (row) => membershipLabel(row.membership) },
  { header: 'Extra roles', value: (row) => row.extraRoles.join('; ') },
  { header: 'Working groups', value: (row) => row.workingGroups.join('; ') },
  { header: 'Room access', value: accessLabel },
  { header: 'Room access since', value: (row) => (row.roomAccess.since ? formatDate(row.roomAccess.since) : '') },
  { header: 'Room access earned', value: (row) => (row.roomAccess.earned ? 'Yes' : 'No') },
  { header: 'Open days', value: semesterText },
  { header: 'Status', value: (row) => statusLabel(row.status) },
  { header: 'Last open day', value: (row) => (row.lastOpenDayAt ? formatDate(row.lastOpenDayAt) : '') },
  { header: 'Next open day', value: nextOpenDayText },
  { header: 'Trainings', value: (row) => row.competencies.map((item) => item.label).join('; ') },
  { header: 'Lab rules', value: labRulesLabel },
];

/** Spreadsheet programs run cells that start with these characters as formulas. */
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";,\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * The rows as CSV with what the table shows. Semicolons separate the cells because Excel with German
 * or Austrian settings splits only on them, and a byte order mark keeps umlauts intact.
 */
export function staffingCsv(rows: SupervisorRow[]): string {
  const lines = [CSV_COLUMNS.map((column) => csvCell(column.header)).join(';')];
  for (const row of rows) lines.push(CSV_COLUMNS.map((column) => csvCell(column.value(row))).join(';'));
  return `${'\uFEFF'}${lines.join('\r\n')}\r\n`;
}
