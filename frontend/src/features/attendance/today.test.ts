import { describe, expect, it } from 'vitest';
import type { OpenDay, Visit } from '../../api/generated/models';
import { isTeam, mergeTeam, teamOf, type Attendee } from './today';

const assignment = (personId: string, displayName: string) => ({ id: `a-${personId}`, personId, displayName });

const day = {
  timeslots: [
    {
      startsAt: '2026-10-13T14:00:00Z',
      endsAt: '2026-10-13T16:00:00Z',
      requirements: [
        { kind: 'supervisor', assignments: [assignment('ada', 'Ada Lovelace')] },
        { kind: 'trainee', assignments: [assignment('alan', 'Alan Turing')] },
      ],
    },
    {
      startsAt: '2026-10-13T16:00:00Z',
      endsAt: '2026-10-13T18:00:00Z',
      requirements: [
        { kind: 'supervisor', assignments: [assignment('ada', 'Ada Lovelace'), assignment('grace', 'Grace Hopper')] },
      ],
    },
  ],
} as unknown as OpenDay;

const visit = { id: 'v', checkedInAt: '2026-10-13T14:05:00Z' } as Visit;

describe('the team of an open day', () => {
  it('lists everybody once with the time from the first to the last timeslot', () => {
    expect(teamOf(day).map(({ name, membership, duty }) => [name, membership, duty])).toEqual([
      ['Ada Lovelace', 'supervisor', '16:00–20:00'],
      ['Alan Turing', 'trainee', '16:00–18:00'],
      ['Grace Hopper', 'supervisor', '18:00–20:00'],
    ]);
  });

  it('adds the visit of who checked in and team members who are here without being signed up', () => {
    const here: Attendee[] = [
      { personId: 'grace', name: 'Grace Hopper', membership: 'supervisor', visit },
      { personId: 'joan', name: 'Joan Clarke', membership: 'supervisor', visit },
      { personId: 'vis', name: 'A Visitor', membership: 'visitor', visit },
    ];
    const merged = mergeTeam(teamOf(day), here);
    expect(merged.map((person) => [person.personId, Boolean(person.visit)])).toEqual([
      ['ada', false],
      ['alan', false],
      ['grace', true],
      ['joan', true],
    ]);
  });

  it('counts somebody on duty as team even with a visitor membership', () => {
    expect(isTeam({ personId: 'x', name: 'X', membership: 'visitor', duty: '16:00–18:00' })).toBe(true);
    expect(isTeam({ personId: 'x', name: 'X', membership: 'visitor' })).toBe(false);
  });
});
