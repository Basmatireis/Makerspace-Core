import { describe, expect, it } from 'vitest';
import type { StaffingRoomAccess, SupervisorRow } from '../../api/generated/models';
import {
  accessVerdict,
  activeFilterCount,
  dropDoneTodos,
  filterDefs,
  filterRows,
  sortRows,
  staffingCsv,
  todoReason,
} from './staffing';

const access = (overrides: Partial<StaffingRoomAccess> = {}): StaffingRoomAccess => ({
  hasAccess: true,
  since: '2026-10-05T10:00:00Z',
  earned: true,
  todo: 'none',
  conditions: [
    { id: 'membership', met: true },
    { id: 'open_days', met: true },
    { id: 'lab_rules', met: true },
  ],
  openDays: { semester: 'Autumn', signedUp: 2, minimum: 2, excused: false },
  missedSemester: null,
  ...overrides,
});

const row = (overrides: Partial<SupervisorRow>): SupervisorRow => ({
  personId: 'p1',
  personVersion: 1,
  name: 'Ada Lovelace',
  membership: 'supervisor',
  extraRoles: [],
  competencies: [],
  hasProfileImage: true,
  laborordnungState: 'current',
  staffed: 1,
  booked: 0,
  staffedAsTrainee: 0,
  minimum: 2,
  minimumSource: 'membership',
  minimumExceptionRole: null,
  excused: false,
  excusalReason: null,
  status: 'missing',
  missing: 1,
  lastOpenDayAt: null,
  nextAssignment: null,
  memberSince: '2026-01-01',
  workingGroups: [],
  roomAccess: access(),
  ...overrides,
});

const ada = row({});
const grace = row({
  personId: 'p2',
  name: 'Grace Hopper',
  membership: 'trainee',
  extraRoles: ['Laser'],
  workingGroups: ['Events'],
  competencies: [{ id: 'c-laser', label: 'Laser cutting' }],
  laborordnungState: 'outdated',
  status: 'ready',
  missing: 0,
  nextAssignment: { openDayId: 'd1', startsAt: '2026-11-10T09:00:00Z', endsAt: '2026-11-10T13:00:00Z' },
});
const alan = row({
  personId: 'p3',
  name: 'Alan Turing',
  status: 'fulfilled',
  booked: 1,
  laborordnungState: 'not_required',
  missing: 0,
  roomAccess: access({ hasAccess: false, todo: 'give' }),
});
const rows = [ada, grace, alan];
const names = (list: SupervisorRow[]) => list.map((item) => item.name);

describe('filterRows', () => {
  it('searches name, role, extra role, status and lab rules label', () => {
    expect(names(filterRows(rows, 'lovelace', {}))).toEqual(['Ada Lovelace']);
    expect(names(filterRows(rows, 'laser', {}))).toEqual(['Grace Hopper']);
    expect(names(filterRows(rows, 'events', {}))).toEqual(['Grace Hopper']);
    expect(names(filterRows(rows, 'below minimum', {}))).toEqual(['Ada Lovelace']);
    expect(names(filterRows(rows, 'not confirmed', {}))).toEqual(['Grace Hopper']);
  });

  it('combines categories and ORs the options of one category', () => {
    expect(names(filterRows(rows, '', { membership: ['trainee'] }))).toEqual(['Grace Hopper']);
    expect(names(filterRows(rows, '', { days: ['missing', 'next'] }))).toEqual(['Ada Lovelace', 'Grace Hopper']);
    expect(names(filterRows(rows, '', { todo: ['give', 'ready'] }))).toEqual(['Grace Hopper', 'Alan Turing']);
    expect(names(filterRows(rows, '', { access: ['no'] }))).toEqual(['Alan Turing']);
    expect(names(filterRows(rows, '', { days: ['next'] }))).toEqual(['Grace Hopper']);
    expect(names(filterRows(rows, '', { labRules: ['confirmed'], days: ['idle'] }))).toEqual(['Ada Lovelace']);
  });

  it('filters by training category and offers the categories people hold', () => {
    const training = filterDefs(rows).find((def) => def.key === 'training');
    expect(training?.options.map((option) => option.label)).toEqual(['Laser cutting', 'No training']);
    expect(names(filterRows(rows, '', { training: ['c-laser'] }))).toEqual(['Grace Hopper']);
    expect(names(filterRows(rows, '', { training: ['__none__'] }))).toEqual(['Ada Lovelace', 'Alan Turing']);
    expect(names(filterRows(rows, 'laser cutting', {}))).toEqual(['Grace Hopper']);
  });

  it('leaves out what the to-do lists and the other columns already say', () => {
    const defs = filterDefs(rows);
    expect(defs.map((def) => def.key)).toEqual(['access', 'membership', 'days', 'training', 'labRules']);
    expect(defs.find((def) => def.key === 'membership')?.options.map((option) => option.label)).toEqual([
      'Supervisor',
      'Trainee',
    ]);
    expect(activeFilterCount({ days: ['missing'], access: ['no', 'unknown'] })).toBe(3);
  });
});

describe('to-dos', () => {
  it('drops a to-do filter once nobody is left on that list', () => {
    expect(dropDoneTodos({ todo: ['give', 'take'], days: ['missing'] }, rows)).toEqual({
      todo: ['give'],
      days: ['missing'],
    });
  });

  it('says why someone is on a list', () => {
    expect(todoReason(alan, 'give')).toBe('2 of 2 open days');
    expect(todoReason(row({ staffedAsTrainee: 3 }), 'ready')).toBe('3 open days as trainee');
    const excused = access({ openDays: { semester: 'Autumn', signedUp: 0, minimum: 0, excused: true } });
    expect(todoReason(row({ roomAccess: excused }), 'give')).toBe('Excused');
    const lost = access({
      todo: 'take',
      earned: false,
      conditions: [
        { id: 'membership', met: true },
        { id: 'open_days', met: false },
        { id: 'lab_rules', met: false },
      ],
      openDays: { semester: 'Autumn', signedUp: 1, minimum: 2, excused: false },
    });
    expect(todoReason(row({ roomAccess: lost }), 'take')).toBe('1 of 2 open days, Lab rules not confirmed');
    const missed = { semester: 'Summer', signedUp: 0, minimum: 2, excused: false };
    expect(todoReason(row({ roomAccess: { ...lost, missedSemester: missed } }), 'take')).toBe(
      '0 of 2 open days in Summer',
    );
    const visitor = access({ todo: 'take', earned: false, conditions: [{ id: 'membership', met: false }] });
    expect(todoReason(row({ membership: 'visitor', roomAccess: visitor }), 'take')).toBe('Visitors get no access');
  });

  it('compares the recorded access with what was earned', () => {
    const verdict = (overrides: Partial<StaffingRoomAccess>) => accessVerdict(row({ roomAccess: access(overrides) }));
    expect(verdict({ hasAccess: null, since: null })).toBe('Has access right now?');
    expect(verdict({ hasAccess: false, todo: 'give' })).toBe('Earned, can be given');
    expect(verdict({ earned: false, todo: 'take' })).toBe('No longer earned');
    expect(verdict({ earned: false })).toBe('Keeps it until the sign-up deadline');
    expect(verdict({ hasAccess: false, earned: false })).toBe('Not earned yet');
  });
});

describe('sortRows', () => {
  it('puts people whose access does not match what they earned first by default', () => {
    expect(names(sortRows(rows, null))).toEqual(['Alan Turing', 'Ada Lovelace', 'Grace Hopper']);
  });

  it('sorts by name in both directions', () => {
    expect(names(sortRows(rows, { key: 'name', direction: 'asc' }))).toEqual([
      'Ada Lovelace',
      'Alan Turing',
      'Grace Hopper',
    ]);
    expect(names(sortRows(rows, { key: 'name', direction: 'desc' }))).toEqual([
      'Grace Hopper',
      'Alan Turing',
      'Ada Lovelace',
    ]);
  });

  it('keeps people with nothing coming up last whichever way the next open day sorts', () => {
    expect(sortRows(rows, { key: 'next', direction: 'asc' })[0].name).toBe('Grace Hopper');
    expect(sortRows(rows, { key: 'next', direction: 'desc' })[0].name).toBe('Grace Hopper');
  });

  it('sorts by distance to the minimum, furthest behind first', () => {
    expect(sortRows(rows, { key: 'progress', direction: 'asc' })[0].name).toBe('Ada Lovelace');
  });
});

describe('staffingCsv', () => {
  it('exports the given rows with what the table shows', () => {
    const lines = staffingCsv([grace]).replace('\uFEFF', '').trim().split('\r\n');
    expect(lines[0]).toBe(
      'Name;System role;Extra roles;Working groups;Room access;Room access since;Room access earned;Open days;Status;Last open day;Next open day;Trainings;Lab rules',
    );
    expect(lines[1]).toMatch(
      /^Grace Hopper;Trainee;Laser;Events;Has access;05\.10\.2026;Yes;1 of 2;Ready for supervisor;;10\.11\.2026 \d\d:\d\d;Laser cutting;Not confirmed$/,
    );
    expect(lines).toHaveLength(2);
  });

  it('quotes cells and defuses spreadsheet formulas', () => {
    const csv = staffingCsv([row({ name: '=HYPERLINK("x"), Eve' })]);
    expect(csv).toContain(`"'=HYPERLINK(""x""), Eve"`);
    expect(staffingCsv([row({ name: 'Eve; Mallory' })])).toContain('"Eve; Mallory";');
  });
});
