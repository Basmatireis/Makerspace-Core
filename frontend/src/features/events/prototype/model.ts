/**
 * PROTOTYPE: sample data and rules for the events UI prototype. Nothing here talks to the API; the shapes are
 * simplified from the real event, session, shift and position models so the prototype can be clicked through
 * without a backend.
 */
import { addCalendarDays, dateInAppTimeZone } from '../../../app/dateTime';
import { dateOf, shortDate, timeRange, weekdayOf } from '../../opendays/model/dates';
import { toInstant } from '../format';

export type Persona = 'supervisor' | 'trainee' | 'organizer';
export type EventStatus = 'draft' | 'confirmed' | 'completed' | 'cancelled';

/** How someone signed up: with their member account, by name and a confirmed e-mail, or without any details. */
export type SignupKind = 'member' | 'verified' | 'anonymous';
export type Helper = { id: string; name: string; external?: boolean; kind?: SignupKind; email?: string };

export const ROLES = ['Supervisor', 'Trainee', 'Visitor'] as const;
export type Role = (typeof ROLES)[number];
/**
 * Who may sign up, for attendees of an event and for each shift position alike:
 * - `roles`: members whose membership role is listed
 * - `members`: anyone with an account
 * - `verified`: anyone, with name and an e-mail address confirmed by a code
 * - `anonymous`: anyone, no details needed (only a count)
 */
export type Who = 'roles' | 'members' | 'verified' | 'anonymous';
export type Policy = {
  who: Who;
  roles: Role[];
  /** For `roles` and `members`: also list the item on the public page (with Sign in). Off hides it there. */
  showPublicly?: boolean;
  /** For `roles` and `members`: trainings (competences from the app's training records) a person must hold. */
  trainings?: string[];
};
/** PROTOTYPE: stands in for the trainings configured under Settings › Trainings. */
export const TRAININGS = ['Laser cutter', '3D printer', 'Soldering', 'CNC mill', 'Workshop safety'] as const;
/** The trainings the "view as" person holds (trained or trainer). */
export const TRAININGS_OF: Record<Persona, readonly string[]> = {
  supervisor: ['Laser cutter', '3D printer', 'Workshop safety'],
  trainee: ['3D printer', 'Soldering', 'Workshop safety'],
  organizer: TRAININGS,
};
export const NEEDS = (policy: Policy, ...trainings: string[]): Policy => ({ ...policy, trainings });
export const missingTrainings = (policy: Policy, persona: Persona) =>
  (policy.trainings ?? []).filter((item) => !TRAININGS_OF[persona].includes(item));
export const MEMBERS: Policy = { who: 'members', roles: [] };
export const VERIFIED: Policy = { who: 'verified', roles: [] };
export const ANONYMOUS: Policy = { who: 'anonymous', roles: [] };
export const ONLY = (...roles: Role[]): Policy => ({ who: 'roles', roles });
/** Whether the public page lists the item at all: always for open rules, for member rules only when chosen. */
export const listedPublicly = (policy: Policy) => isPublic(policy) || Boolean(policy.showPublicly);
/** Without an account people can only sign up when the policy is `verified` or `anonymous`. */
export const isPublic = (policy: Policy) => policy.who === 'verified' || policy.who === 'anonymous';

export function policyLabel(policy: Policy): string {
  const base = whoLabel(policy);
  return policy.trainings?.length ? `${base} · ${policy.trainings.join(', ')} training` : base;
}
function whoLabel(policy: Policy): string {
  switch (policy.who) {
    case 'roles':
      return `${policy.roles.join(' or ') || 'No role'} only`;
    case 'members':
      return 'Members';
    case 'verified':
      return 'Anyone, confirmed e-mail';
    default:
      return 'Anyone, anonymous';
  }
}

export type Attendance = { capacity: number | null; policy: Policy; attendees: Helper[] };
export type Position = {
  id: string;
  name: string;
  required: number;
  helpers: Helper[];
  policy: Policy;
};
export type Shift = {
  id: string;
  eventId: string;
  sessionId?: string;
  name: string;
  startsAt: string;
  endsAt: string;
  description?: string;
  positions: Position[];
  /** Participants of this shift (for example a guided tour), separate from its helper positions. */
  attendance?: Attendance | null;
};
export type Session = {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string;
  location?: string;
  description?: string;
  /** Off keeps the session internal (setup, teardown): members see it, the public page does not. */
  isPublic?: boolean;
  /** Registrations for this programme item only (a workshop within the event). */
  attendance?: Attendance | null;
};
export type Task = { id: string; title: string; dueOn: string; done: boolean; assignee?: string };
export type ProtoEvent = {
  id: string;
  name: string;
  status: EventStatus;
  location: string;
  owner: string;
  description: string;
  publicLive: boolean;
  publicTitle: string;
  publicDescription: string;
  /** Banner image of the public page (an object URL in the prototype). */
  publicImage?: string;
  accent: string;
  sessions: Session[];
  shifts: Shift[];
  tasks: Task[];
  /** Visitors and participants, separate from the helpers in the shifts. Null when the event takes no registrations. */
  attendance: Attendance | null;
};

export const ME: Helper = { id: 'me', name: 'Ada Lovelace' };
const PEOPLE: Helper[] = [
  { id: 'p1', name: 'Grace Hopper' },
  { id: 'p2', name: 'Alan Turing' },
  { id: 'p3', name: 'Hedy Lamarr' },
  { id: 'p4', name: 'Linus Torvalds' },
  { id: 'p5', name: 'Margaret Hamilton' },
  { id: 'p6', name: 'Katherine Johnson' },
  { id: 'p7', name: 'Tim Berners-Lee' },
];
export const ASSIGNABLE = PEOPLE;
const p = (index: number) => PEOPLE[index];

const today = () => dateInAppTimeZone(new Date());
const dayOn = (offset: number) => addCalendarDays(today(), offset);
/** Wall-clock time in the makerspace's time zone, `days` from today. */
const at = (days: number, time: string): string => toInstant(dayOn(days), time);
/** Days until the next given ISO weekday (1 = Monday) at least `min` days ahead, plus `weeks` weeks. */
function nextWeekday(weekday: number, min = 1, weeks = 0): number {
  let offset = (weekday - weekdayOf(today()) + 7) % 7;
  if (offset < min) offset += 7;
  return offset + weeks * 7;
}

let seq = 0;
const id = (prefix: string) => `${prefix}-${++seq}`;
/** A fresh id for things created in the prototype's edit dialogs. */
export const newId = (prefix: string) => `${prefix}-new-${++seq}`;

function position(name: string, required: number, helpers: Helper[] = [], policy: Policy = MEMBERS): Position {
  return { id: id('pos'), name, required, helpers, policy };
}

function shift(
  eventId: string,
  name: string,
  day: number,
  from: string,
  to: string,
  positions: Position[],
  extra: Partial<Shift> = {},
): Shift {
  return { id: id('shift'), eventId, name, startsAt: at(day, from), endsAt: at(day, to), positions, ...extra };
}

type Seed = Omit<ProtoEvent, 'attendance'> & { attendance?: Attendance | null };
const guest = (name: string, kind: SignupKind, email?: string): Helper => ({
  id: id('guest'),
  name,
  kind,
  email,
  external: kind !== 'member',
});

function seed(): ProtoEvent[] {
  const lnf = nextWeekday(5, 3); // a Friday
  const repair = nextWeekday(6, 2); // a Saturday
  const school = nextWeekday(3, 5, 1); // a Wednesday, ~1–2 weeks ahead
  const tour = nextWeekday(2, 1); // a Tuesday this or next week
  const xmas = nextWeekday(4, 10, 1); // a Thursday ~2–3 weeks ahead
  const fair = 60;
  const arduino = nextWeekday(4, 6); // a Thursday ~1 week ahead
  const laser = nextWeekday(1, 8); // a Monday ~1–2 weeks ahead
  const list: Seed[] = [
    {
      id: 'lnf',
      name: 'Lange Nacht der Forschung',
      status: 'confirmed',
      location: 'Makerspace, Inffeldgasse',
      owner: 'Grace Hopper',
      description:
        'We open the workshop for the city-wide research night: live printing, laser demos and a soldering corner.',
      publicLive: true,
      publicTitle: 'Lange Nacht der Forschung im Makerspace',
      publicDescription:
        'Watch 3D printers and laser cutters at work, solder your own blinking badge and talk to our members about their projects. Free entry, no registration needed for visitors.',
      accent: '#8a3ffc',
      sessions: [
        {
          id: 'lnf-s1',
          name: 'Setup',
          startsAt: at(lnf, '14:00'),
          endsAt: at(lnf, '17:00'),
          location: 'Workshop',
          isPublic: false,
        },
        {
          id: 'lnf-s2',
          name: 'Open house',
          startsAt: at(lnf, '17:00'),
          endsAt: at(lnf, '23:00'),
          location: 'Whole space',
          description: 'Demos at every machine, soldering corner in the seminar room.',
        },
        {
          id: 'lnf-s4',
          name: 'Soldering workshop for kids',
          startsAt: at(lnf, '18:00'),
          endsAt: at(lnf, '19:30'),
          location: 'Seminar room',
          description: 'Ages 8–14, a blinking badge to take home. Places are limited.',
          attendance: {
            capacity: 10,
            policy: VERIFIED,
            attendees: [
              guest('Mia Berger', 'verified', 'mia.berger@example.org'),
              guest('Jonas Wolf', 'verified', 'jonas.wolf@example.org'),
              guest('Lena Huber', 'verified', 'lena.huber@example.org'),
              guest('Paul Gruber', 'verified', 'paul.gruber@example.org'),
            ],
          },
        },
        {
          id: 'lnf-s3',
          name: 'Teardown',
          startsAt: at(lnf, '23:00'),
          endsAt: at(lnf + 1, '00:30'),
          location: 'Workshop',
          isPublic: false,
        },
      ],
      shifts: [
        shift('lnf', 'Setup crew', lnf, '14:00', '17:00', [position('Setup', 4, [p(0), p(3)])], {
          sessionId: 'lnf-s1',
        }),
        shift(
          'lnf',
          'Early demos',
          lnf,
          '17:00',
          '20:00',
          [
            position('Laser cutter demo', 1, [], NEEDS(ONLY('Supervisor'), 'Laser cutter')),
            position('3D printing demo', 2, [p(1)], ONLY('Supervisor')),
            position('Soldering corner', 2, [p(4)], NEEDS(MEMBERS, 'Soldering')),
            position('Welcome desk', 2, [], VERIFIED),
          ],
          { sessionId: 'lnf-s2', description: 'Machine demos need a supervisor who is trained on the machine.' },
        ),
        shift(
          'lnf',
          'Late demos',
          lnf,
          '20:00',
          '23:00',
          [
            position('Laser cutter demo', 1, [p(2)], ONLY('Supervisor')),
            position('3D printing demo', 2, [], NEEDS(MEMBERS, '3D printer')),
            position('Soldering corner', 2, [], NEEDS(MEMBERS, 'Soldering')),
          ],
          { sessionId: 'lnf-s2' },
        ),
        shift(
          'lnf',
          'Teardown crew',
          lnf,
          '23:00',
          '23:59',
          [position('Teardown', 8, [p(0), p(1), p(3), p(4), p(6)])],
          {
            sessionId: 'lnf-s3',
          },
        ),
      ],
      tasks: [
        { id: id('t'), title: 'Order solder kits', dueOn: dayOn(-1), done: false, assignee: 'Hedy Lamarr' },
        { id: id('t'), title: 'Print signage', dueOn: dayOn(lnf - 2), done: false, assignee: 'Grace Hopper' },
        { id: id('t'), title: 'Book extra tables', dueOn: dayOn(-5), done: true, assignee: 'Alan Turing' },
        { id: id('t'), title: 'Brief the welcome desk', dueOn: dayOn(lnf - 1), done: false },
        { id: id('t'), title: 'Collect photo consent forms', dueOn: dayOn(lnf), done: false, assignee: 'Ada Lovelace' },
        { id: id('t'), title: 'Send thank-you mail to helpers', dueOn: dayOn(lnf + 3), done: false },
        {
          id: id('t'),
          title: 'Ask the city for a poster slot',
          dueOn: dayOn(-9),
          done: true,
          assignee: 'Grace Hopper',
        },
      ],
    },
    {
      id: 'repair',
      name: 'Repair Café',
      status: 'confirmed',
      location: 'Seminar room',
      owner: 'Hedy Lamarr',
      description: 'Monthly repair café with the Stadtteilzentrum. Bring tools for small electronics and textiles.',
      publicLive: true,
      publicTitle: 'Repair Café',
      publicDescription: 'Bring your broken toaster, lamp or jacket and repair it together with us.',
      accent: '#009d9a',
      sessions: [{ id: 'rep-s1', name: 'Repair Café', startsAt: at(repair, '10:00'), endsAt: at(repair, '15:00') }],
      shifts: [
        shift('repair', 'Morning', repair, '10:00', '12:30', [
          position('Electronics bench', 2, [p(1)], ONLY('Supervisor')),
          position('Textiles', 1, [p(5)]),
          position('Reception', 1, [], VERIFIED),
        ]),
        shift('repair', 'Afternoon', repair, '12:30', '15:00', [
          position('Electronics bench', 2, [], ONLY('Supervisor')),
          position('Textiles', 1, []),
          position('Reception', 1, [], VERIFIED),
        ]),
      ],
      tasks: [{ id: id('t'), title: 'Restock fuses', dueOn: dayOn(repair - 1), done: false, assignee: 'Hedy Lamarr' }],
      attendance: {
        capacity: null,
        policy: ANONYMOUS,
        attendees: [guest('Anonymous', 'anonymous'), guest('Anonymous', 'anonymous'), guest('Anonymous', 'anonymous')],
      },
    },
    {
      id: 'tour',
      name: 'First-semester tour',
      status: 'confirmed',
      location: 'Entrance hall',
      owner: 'Alan Turing',
      description: 'Short guided tours for first-semester students, every 30 minutes.',
      publicLive: false,
      publicTitle: '',
      publicDescription: '',
      accent: '#0f62fe',
      sessions: [],
      shifts: [
        shift('tour', 'Tour guides', tour, '12:00', '14:00', [position('Guide', 2, [p(3), p(6)])], {
          attendance: {
            capacity: 40,
            policy: VERIFIED,
            attendees: [
              guest('Sara Novak', 'verified', 'sara.novak@example.org'),
              guest('Tim Bauer', 'verified', 'tim.bauer@example.org'),
            ],
          },
        }),
        shift('tour', 'Tour guides', tour, '14:00', '16:00', [position('Guide', 2, [p(2)])], {
          attendance: { capacity: 15, policy: MEMBERS, attendees: [] },
        }),
      ],
      tasks: [],
    },
    {
      id: 'school',
      name: '3D printing for school classes',
      status: 'confirmed',
      location: 'Workshop',
      owner: 'Margaret Hamilton',
      description:
        'A school class designs and prints a key tag. Supervisors run the printers, trainees help at the PCs.',
      publicLive: false,
      publicTitle: '',
      publicDescription: '',
      accent: '#ee5396',
      sessions: [],
      shifts: [
        shift('school', 'Workshop', school, '09:00', '12:00', [
          position('Printer supervisor', 2, [], NEEDS(ONLY('Supervisor'), '3D printer')),
          position('CAD helper', 2, [p(6)], ONLY('Trainee')),
        ]),
      ],
      tasks: [
        {
          id: id('t'),
          title: 'Prepare filament',
          dueOn: dayOn(school - 1),
          done: false,
          assignee: 'Margaret Hamilton',
        },
      ],
    },
    {
      id: 'xmas',
      name: 'Christmas party',
      status: 'confirmed',
      location: 'Whole space',
      owner: 'Grace Hopper',
      description: 'Members only. Punch, cookies and a laser-cut ornament workshop.',
      publicLive: false,
      publicTitle: '',
      publicDescription: '',
      accent: '#da1e28',
      sessions: [],
      shifts: [
        shift('xmas', 'Ornament workshop', xmas, '18:00', '20:00', [
          position('Laser cutter', 1, [p(1)], NEEDS(ONLY('Supervisor'), 'Laser cutter')),
          position('Helper', 2, [p(4), p(5)]),
        ]),
        shift('xmas', 'Bar', xmas, '18:00', '22:00', [position('Bar', 2, [p(2)])]),
        shift('xmas', 'Clean-up crew', xmas, '22:00', '23:30', [position('Clean-up', 14, PEOPLE.slice())]),
      ],
      tasks: [],
      attendance: {
        capacity: 40,
        policy: MEMBERS,
        attendees: [p(0), p(1), p(2), p(4), p(5)].map((item) => ({ ...item, kind: 'member' as const })),
      },
    },
    {
      id: 'arduino',
      name: 'Arduino for beginners',
      status: 'confirmed',
      location: 'Seminar room',
      owner: 'Hedy Lamarr',
      description: 'Two-hour workshop: blink an LED, read a sensor, build a tiny thermometer. Kits are provided.',
      publicLive: true,
      publicTitle: 'Workshop: Arduino for beginners',
      publicDescription:
        'No experience needed. In two hours you blink an LED, read a temperature sensor and build a tiny thermometer to take home. Kits are provided, bring a laptop if you have one.',
      accent: '#0072c3',
      sessions: [
        {
          id: 'ard-s1',
          name: 'Workshop',
          startsAt: at(arduino, '18:00'),
          endsAt: at(arduino, '20:00'),
          location: 'Seminar room',
        },
      ],
      shifts: [
        shift('arduino', 'Workshop', arduino, '17:30', '20:30', [
          position('Tutor', 2, [p(2)], ONLY('Supervisor')),
          position('Kit helper', 1, [], { ...ONLY('Supervisor', 'Trainee'), showPublicly: true }),
        ]),
      ],
      tasks: [
        { id: id('t'), title: 'Count Arduino kits', dueOn: dayOn(arduino - 2), done: false, assignee: 'Hedy Lamarr' },
      ],
      attendance: {
        capacity: 12,
        policy: VERIFIED,
        attendees: [
          guest('Marie Curie', 'verified', 'marie@example.org'),
          guest('Nikola Tesla', 'verified', 'nikola@example.org'),
          { ...p(6), kind: 'member' },
          guest('Ada Yonath', 'verified', 'ada.y@example.org'),
          guest('Rosalind Franklin', 'verified', 'rosalind@example.org'),
          guest('Carl Gauss', 'verified', 'carl@example.org'),
          guest('Emmy Noether', 'verified', 'emmy@example.org'),
          guest('Lise Meitner', 'verified', 'lise@example.org'),
          guest('Max Planck', 'verified', 'max@example.org'),
        ],
      },
    },
    {
      id: 'laser',
      name: 'Laser cutter introduction',
      status: 'confirmed',
      location: 'Workshop',
      owner: 'Alan Turing',
      description: 'Safety briefing and first cut. Required before using the laser cutter on your own.',
      publicLive: false,
      publicTitle: '',
      publicDescription: '',
      accent: '#a2191f',
      sessions: [],
      shifts: [
        shift('laser', 'Instructor', laser, '17:00', '19:00', [position('Instructor', 1, [], ONLY('Supervisor'))]),
      ],
      tasks: [],
      attendance: {
        capacity: 6,
        policy: ONLY('Trainee', 'Visitor'),
        attendees: [
          { ...p(3), kind: 'member' },
          { ...p(5), kind: 'member' },
        ],
      },
    },
    {
      id: 'fair',
      name: 'Maker Faire Graz 2027',
      status: 'draft',
      location: 'Messe Graz',
      owner: 'Grace Hopper',
      description: 'Booth at the Maker Faire. Programme and shifts still being planned.',
      publicLive: false,
      publicTitle: '',
      publicDescription: '',
      accent: '#ff832b',
      sessions: [],
      shifts: [shift('fair', 'Booth', fair, '10:00', '18:00', [position('Booth', 3, [])])],
      tasks: [{ id: id('t'), title: 'Apply for booth', dueOn: dayOn(10), done: false }],
    },
    {
      id: 'halloween',
      name: 'Halloween soldering night',
      status: 'completed',
      location: 'Seminar room',
      owner: 'Linus Torvalds',
      description: 'Spooky LED pumpkins.',
      publicLive: false,
      publicTitle: '',
      publicDescription: '',
      accent: '#6f6f6f',
      sessions: [],
      shifts: [
        shift('halloween', 'Soldering', -36, '18:00', '21:00', [
          position('Supervisor', 2, [ME, p(3)], ONLY('Supervisor')),
        ]),
      ],
      tasks: [],
    },
  ];
  return list.map((event) => ({ ...event, attendance: event.attendance ?? null }));
}

export const initialEvents = seed;

// ---- Rules -------------------------------------------------------------------------------------------------------

export const roleOf = (persona: Persona): Role => (persona === 'trainee' ? 'Trainee' : 'Supervisor');
/** Whether a signed-in member with this persona passes the policy. */
export const allows = (policy: Policy, persona: Persona) =>
  (policy.who !== 'roles' || policy.roles.includes(roleOf(persona))) && missingTrainings(policy, persona).length === 0;

/** What people register for: the whole event, one programme item or one shift. */
export type AttendTarget = { eventId: string; sessionId?: string; shiftId?: string };
export function attendanceOf(event: ProtoEvent, target: AttendTarget): Attendance | null {
  if (target.sessionId) return event.sessions.find((item) => item.id === target.sessionId)?.attendance ?? null;
  if (target.shiftId) return event.shifts.find((item) => item.id === target.shiftId)?.attendance ?? null;
  return event.attendance;
}
export function targetName(event: ProtoEvent, target: AttendTarget): string {
  if (target.sessionId) return event.sessions.find((item) => item.id === target.sessionId)?.name ?? event.name;
  if (target.shiftId) return event.shifts.find((item) => item.id === target.shiftId)?.name ?? event.name;
  return event.name;
}

export type AttendState = 'registered' | 'open' | 'full' | 'role' | 'closed' | 'none';
export function attendState(
  event: ProtoEvent,
  persona: Persona,
  attendance: Attendance | null = event.attendance,
): AttendState {
  if (!attendance) return 'none';
  if (attendance.attendees.some((item) => item.id === ME.id)) return 'registered';
  if (event.status !== 'confirmed' || scopeOf(event) !== 'upcoming') return 'closed';
  if (attendance.capacity !== null && attendance.attendees.length >= attendance.capacity) return 'full';
  if (!allows(attendance.policy, persona)) return 'role';
  return 'open';
}
export const placesLeft = (attendance: Attendance) =>
  attendance.capacity === null ? null : Math.max(0, attendance.capacity - attendance.attendees.length);
export const isOrganizer = (persona: Persona) => persona === 'organizer';

export const isMine = (position: Position) => position.helpers.some((helper) => helper.id === ME.id);
export const free = (position: Position) => Math.max(0, position.required - position.helpers.length);
export const ended = (shift: Shift, now = Date.now()) => new Date(shift.endsAt).getTime() <= now;
export const inShift = (shift: Shift) => shift.positions.some(isMine);
export const overlaps = (a: Shift, b: Shift) => a.id !== b.id && a.startsAt < b.endsAt && b.startsAt < a.endsAt;

export type JoinState =
  | { kind: 'joinable' }
  | { kind: 'mine' }
  | { kind: 'full' }
  | { kind: 'role'; roles: string[] }
  | { kind: 'training'; missing: string[] }
  | { kind: 'members' }
  | { kind: 'in-shift' }
  | { kind: 'closed' };

/** Whether the viewer can take a place in a position, and why not. */
export function joinState(event: ProtoEvent, shift: Shift, position: Position, persona: Persona): JoinState {
  if (isMine(position)) return { kind: 'mine' };
  if (event.status !== 'confirmed' || ended(shift)) return { kind: 'closed' };
  if (free(position) === 0) return { kind: 'full' };
  if (position.policy.who === 'roles' && !position.policy.roles.includes(roleOf(persona)))
    return { kind: 'role', roles: position.policy.roles };
  const missing = missingTrainings(position.policy, persona);
  if (missing.length) return { kind: 'training', missing };
  if (inShift(shift)) return { kind: 'in-shift' };
  return { kind: 'joinable' };
}

export type ShiftRef = { event: ProtoEvent; shift: Shift };

export function allShifts(events: ProtoEvent[]): ShiftRef[] {
  return events
    .flatMap((event) => event.shifts.map((item) => ({ event, shift: item })))
    .sort((a, b) => a.shift.startsAt.localeCompare(b.shift.startsAt));
}

export function myShifts(events: ProtoEvent[]): ShiftRef[] {
  return allShifts(events).filter(({ shift }) => inShift(shift));
}

/** The shifts the person can still sign up for, soonest first. */
export function openForMe(events: ProtoEvent[], persona: Persona): ShiftRef[] {
  return allShifts(events).filter(({ event, shift }) =>
    shift.positions.some((item) => joinState(event, shift, item, persona).kind === 'joinable'),
  );
}

export function conflictOf(events: ProtoEvent[], shift: Shift): ShiftRef | undefined {
  return myShifts(events).find((ref) => overlaps(ref.shift, shift));
}

export const shortOf = (shift: Shift) => shift.positions.reduce((sum, item) => sum + free(item), 0);
export const filledOf = (event: ProtoEvent) =>
  event.shifts.reduce(
    (sum, item) => sum + item.positions.reduce((s, pos) => s + Math.min(pos.helpers.length, pos.required), 0),
    0,
  );
export const requiredOf = (event: ProtoEvent) =>
  event.shifts.reduce((sum, item) => sum + item.positions.reduce((s, pos) => s + pos.required, 0), 0);

export function rangeOf(event: ProtoEvent): { startsAt: string; endsAt: string } | null {
  const items = [...event.sessions, ...event.shifts];
  if (!items.length) return null;
  return {
    startsAt: items.map((item) => item.startsAt).sort()[0],
    endsAt: items
      .map((item) => item.endsAt)
      .sort()
      .at(-1) as string,
  };
}

export type Scope = 'upcoming' | 'drafts' | 'past';
export function scopeOf(event: ProtoEvent): Scope {
  if (event.status === 'draft') return 'drafts';
  if (event.status === 'completed' || event.status === 'cancelled') return 'past';
  const range = rangeOf(event);
  return range && new Date(range.endsAt).getTime() < Date.now() ? 'past' : 'upcoming';
}

export const publicSessions = (event: ProtoEvent) => event.sessions.filter((session) => session.isPublic !== false);

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/** The event's dates for lists: one day with its times, or the first and last day. */
export function rangeLabel(event: ProtoEvent) {
  const range = rangeOf(event);
  if (!range) return 'No date yet';
  const start = dateOf(range.startsAt);
  const end = dateOf(range.endsAt);
  return start === end
    ? `${shortDate(start)}, ${timeRange(range.startsAt, range.endsAt)}`
    : `${shortDate(start)} – ${shortDate(end)}`;
}
