// PROTOTYPE: sample people and the rules that compare earned room access with the access recorded by hand.
export type Role = 'supervisor' | 'trainee' | 'visitor';
export type AccessState = 'yes' | 'no' | 'unknown';
export type AccessEntry = { state: AccessState; on: string; by: string; note?: string };
export type Person = {
  id: string;
  name: string;
  role: Role;
  extra: string[];
  groups: string[];
  trainings: string[];
  email: string;
  since: string;
  staffed: string[];
  booked: string[];
  asTrainee: number;
  minimum: number;
  excused?: string;
  labRules: boolean;
  photo: boolean;
  lastStaffed: string | null;
  past: Array<{ semester: string; count: number; minimum: number }>;
  /** Newest first. Empty: nobody has recorded it yet. */
  access: AccessEntry[];
};
export type AccessRules = { trainees: boolean; minimum: boolean; labRules: boolean; photo: boolean };

export const TODAY = '2026-12-25';
export const DEADLINE = '2026-12-15';
/** Open days as trainee before someone is ready, from the existing rules. */
export const READY_AFTER = 3;
export const ME = 'Noel';
export const initialRules: AccessRules = { trainees: true, minimum: true, labRules: true, photo: false };

export const day = (iso: string, withYear = false) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(iso));
export const weekday = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso));

export const accessOf = (person: Person): AccessEntry | null => person.access[0] ?? null;
export const stateOf = (person: Person): AccessState => accessOf(person)?.state ?? 'unknown';
export const signedUp = (person: Person) => person.staffed.length + person.booked.length;
export const missing = (person: Person) => (person.excused || person.role === 'visitor' ? 0 : Math.max(0, person.minimum - signedUp(person)));
export const readyForSupervisor = (person: Person) => person.role === 'trainee' && person.asTrainee >= READY_AFTER;
export const roleLabel = (role: Role) => ({ supervisor: 'Supervisor', trainee: 'Trainee', visitor: 'Visitor' })[role];

export type Condition = { id: string; label: string; met: boolean; detail: string };
export function conditions(person: Person, rules: AccessRules): Condition[] {
  const list: Condition[] = [
    {
      id: 'role',
      label: rules.trainees ? 'Supervisor or trainee' : 'Supervisor',
      met: person.role === 'supervisor' || (rules.trainees && person.role === 'trainee'),
      detail: roleLabel(person.role),
    },
  ];
  if (person.role === 'visitor') return list;
  if (rules.minimum)
    list.push({
      id: 'minimum',
      label: 'Open days',
      met: missing(person) === 0,
      detail: person.excused ? 'Excused' : person.minimum === 0 ? 'No minimum' : `${signedUp(person)} of ${person.minimum}`,
    });
  if (rules.labRules) list.push({ id: 'lab', label: 'Lab rules', met: person.labRules, detail: person.labRules ? 'Confirmed' : 'Not confirmed' });
  if (rules.photo) list.push({ id: 'photo', label: 'Profile photo', met: person.photo, detail: person.photo ? 'Uploaded' : 'Missing' });
  return list;
}
export const earned = (person: Person, rules: AccessRules) => conditions(person, rules).every((item) => item.met);

/** What the recorded access should become: it differs from what the person has earned. */
export type Todo = 'give' | 'take' | null;
export function todoOf(person: Person, rules: AccessRules): Todo {
  const state = stateOf(person);
  if (state === 'unknown') return null;
  if (state === 'no') return earned(person, rules) ? 'give' : null;
  const failed = conditions(person, rules).filter((item) => !item.met);
  // Until the sign-up deadline nobody loses access for open days that are still missing.
  return failed.some((item) => item.id !== 'minimum' || TODAY > DEADLINE) ? 'take' : null;
}
export function reason(person: Person, rules: AccessRules): string {
  const list = conditions(person, rules);
  const failed = list.filter((item) => !item.met);
  if (failed.length === 0) {
    const days = list.find((item) => item.id === 'minimum');
    return days ? (person.excused || person.minimum === 0 ? days.detail : `${days.detail} open days`) + ', nothing missing' : 'Nothing missing';
  }
  return failed
    .map((item) =>
      item.id === 'role'
        ? person.role === 'visitor' ? 'No longer on the team' : 'Not a supervisor'
        : item.id === 'minimum' ? `${item.detail} open days` : item.id === 'lab' ? 'Lab rules not confirmed' : 'Profile photo missing',
    )
    .join(', ');
}

const T = { print: '3D printing', laser: 'Laser cutting', elec: 'Electronics', textile: 'Textile', wood: 'Woodwork', cnc: 'CNC milling', resin: 'Resin printing', solder: 'SMD soldering', vinyl: 'Vinyl cutting', scan: '3D scanning' };
let next = 0;
const person = (name: string, rest: Partial<Person>): Person => ({
  id: `p${++next}`,
  name,
  role: 'supervisor',
  extra: [],
  groups: [],
  trainings: [],
  email: `${name.split(' ')[0].toLowerCase()}@example.org`,
  since: '2025-03-01',
  staffed: [],
  booked: [],
  asTrainee: 0,
  minimum: 2,
  labRules: true,
  photo: true,
  lastStaffed: rest.staffed?.at(-1) ?? null,
  past: [],
  access: [{ state: 'yes', on: '2026-10-05', by: 'Miriam Auer' }],
  ...rest,
});
const past = (summer: number, winter?: number) => [
  { semester: 'Summer 2026', count: summer, minimum: 2 },
  ...(winter === undefined ? [] : [{ semester: 'Winter 2025', count: winter, minimum: 2 }]),
];
const took: AccessEntry[] = [
  { state: 'no', on: '2026-07-06', by: 'Miriam Auer', note: 'Minimum not reached in summer' },
  { state: 'yes', on: '2025-10-06', by: 'Miriam Auer' },
];

export const people: Person[] = [
  person('Lena Hofer', { groups: ['3D printing'], trainings: [T.print, T.laser], staffed: ['2026-10-24', '2026-12-12'], past: past(0, 2), access: took }),
  person('Paul Steiner', { trainings: [T.elec], staffed: ['2026-11-21'], booked: ['2027-01-16'], past: past(1, 2), access: took }),
  person('Aylin Demir', { role: 'trainee', trainings: [T.print], since: '2026-10-08', staffed: ['2026-10-31', '2026-11-21', '2026-12-12'], asTrainee: 3, access: [{ state: 'no', on: '2026-10-08', by: 'Miriam Auer', note: 'New, access after two open days' }] }),
  person('Tobias Egger', { groups: ['Laser'], trainings: [T.laser, T.wood], lastStaffed: '2026-06-13', past: past(2, 3) }),
  person('Sarah Wolf', { staffed: ['2026-10-24'], trainings: [T.textile], past: past(2, 2) }),
  person('Jonas Pichler', { role: 'visitor', minimum: 0, lastStaffed: '2026-06-27', since: '2024-10-01', past: past(1, 2), access: [{ state: 'yes', on: '2025-10-06', by: 'Miriam Auer' }] }),
  person('Miriam Auer', { extra: ['Management'], groups: ['Events'], trainings: Object.values(T), since: '2023-10-01', minimum: 0, staffed: ['2026-11-07'], past: past(3, 4), access: [{ state: 'yes', on: '2024-10-07', by: 'Noel' }] }),
  person('David Kern', { groups: ['3D printing'], trainings: [T.print, T.elec], staffed: ['2026-10-31', '2026-11-28'], booked: ['2027-01-09'], past: past(4, 3) }),
  person('Nina Baumgartner', { trainings: [T.laser], staffed: ['2026-11-07', '2026-12-05'], past: past(2) }),
  person('Felix Moser', { groups: ['Electronics'], trainings: [T.elec], staffed: ['2026-11-14'], booked: ['2027-01-23'], past: past(2, 2) }),
  person('Clara Winkler', { excused: 'Semester abroad', trainings: [T.textile, T.print], lastStaffed: '2026-06-20', past: past(3, 2) }),
  person('Emil Gruber', { trainings: [T.wood], staffed: ['2026-10-24', '2026-11-28'], labRules: false, past: past(1), access: took }),
  person('Hanna Fuchs', { role: 'trainee', since: '2026-10-22', staffed: ['2026-11-28'], asTrainee: 1, photo: false, access: [{ state: 'no', on: '2026-10-22', by: 'Miriam Auer' }] }),
  person('Marko Ilić', { role: 'trainee', since: '2026-11-03', booked: ['2027-01-09', '2027-01-16'], trainings: [T.laser], access: [] }),
  person('Julia Reiter', { staffed: ['2026-10-31', '2026-12-05'], groups: ['Events'], trainings: [T.print], past: past(2, 2), access: [] }),
  person('Simon Lackner', { extra: ['Treasurer'], minimum: 1, staffed: ['2026-11-14'], past: [{ semester: 'Summer 2026', count: 1, minimum: 1 }] }),
  person('Eva Schwarz', { trainings: [T.laser, T.print], staffed: ['2026-11-07'], booked: ['2027-01-23'], past: past(2, 1) }),
  person('Leo Brandl', { lastStaffed: '2026-05-30', past: past(1, 1), access: took }),
  person('Katrin Posch', { trainings: [T.vinyl], lastStaffed: '2026-06-06', past: past(2) }),
  person('Benjamin Haas', { staffed: ['2026-11-14'], past: past(3, 2) }),
  person('Zeynep Kaya', { trainings: [T.print, T.scan, T.resin], lastStaffed: '2026-05-23', past: past(2, 2) }),
  person('Oliver Thaler', { lastStaffed: '2026-06-13', past: past(2, 1) }),
  person('Ronja Leitner', { trainings: [T.solder, T.elec], staffed: ['2026-10-31'], past: past(2) }),
  person('Matteo Berger', { role: 'trainee', since: '2026-10-08', trainings: [T.laser], staffed: ['2026-10-24', '2026-11-14', '2026-12-05'], asTrainee: 3 }),
  person('Ida Novak', { role: 'trainee', since: '2026-10-15', trainings: [T.elec, T.print], staffed: ['2026-10-31', '2026-11-07', '2026-11-28', '2026-12-12'], asTrainee: 4 }),
];
