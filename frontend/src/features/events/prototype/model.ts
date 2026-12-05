/**
 * PROTOTYPE: sample data and rules for the events UI prototype. Nothing here talks to the API; the shapes are
 * simplified from the real event, session, shift and position models so the prototype can be clicked through
 * without a backend.
 */
import { addCalendarDays, dateInAppTimeZone } from '../../../app/dateTime';
import { weekdayOf } from '../../opendays/model/dates';
import { toInstant } from '../format';

export type Persona = 'supervisor' | 'trainee' | 'organizer';
export type EventStatus = 'draft' | 'confirmed' | 'completed' | 'cancelled';

export type Helper = { id: string; name: string; external?: boolean };
export type Position = {
  id: string;
  name: string;
  required: number;
  /** Empty when everyone may take it. */
  roles: ('Supervisor' | 'Trainee')[];
  helpers: Helper[];
  /** Also offered on the public page to people without an account. */
  publicSignup?: boolean;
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
};
export type Session = {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string;
  location?: string;
  description?: string;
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
  accent: string;
  sessions: Session[];
  shifts: Shift[];
  tasks: Task[];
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

function position(
  name: string,
  required: number,
  helpers: Helper[] = [],
  roles: Position['roles'] = [],
  publicSignup = false,
): Position {
  return { id: id('pos'), name, required, roles, helpers, publicSignup };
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

function seed(): ProtoEvent[] {
  const lnf = nextWeekday(5, 3); // a Friday
  const repair = nextWeekday(6, 2); // a Saturday
  const school = nextWeekday(3, 5, 1); // a Wednesday, ~1–2 weeks ahead
  const tour = nextWeekday(2, 1); // a Tuesday this or next week
  const xmas = nextWeekday(4, 10, 1); // a Thursday ~2–3 weeks ahead
  const fair = 60;
  return [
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
        { id: 'lnf-s1', name: 'Setup', startsAt: at(lnf, '14:00'), endsAt: at(lnf, '17:00'), location: 'Workshop' },
        {
          id: 'lnf-s2',
          name: 'Open house',
          startsAt: at(lnf, '17:00'),
          endsAt: at(lnf, '23:00'),
          location: 'Whole space',
          description: 'Demos at every machine, soldering corner in the seminar room.',
        },
        {
          id: 'lnf-s3',
          name: 'Teardown',
          startsAt: at(lnf, '23:00'),
          endsAt: at(lnf + 1, '00:30'),
          location: 'Workshop',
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
            position('Laser cutter demo', 1, [], ['Supervisor']),
            position('3D printing demo', 2, [p(1)], ['Supervisor']),
            position('Soldering corner', 2, [p(4)]),
            position('Welcome desk', 2, [], [], true),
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
            position('Laser cutter demo', 1, [p(2)], ['Supervisor']),
            position('3D printing demo', 2, [], ['Supervisor']),
            position('Soldering corner', 2, []),
          ],
          { sessionId: 'lnf-s2' },
        ),
        shift('lnf', 'Teardown crew', lnf, '23:00', '23:59', [position('Teardown', 4, [p(0)])], {
          sessionId: 'lnf-s3',
        }),
      ],
      tasks: [
        { id: id('t'), title: 'Order solder kits', dueOn: dayOn(-1), done: false, assignee: 'Hedy Lamarr' },
        { id: id('t'), title: 'Print signage', dueOn: dayOn(lnf - 2), done: false, assignee: 'Grace Hopper' },
        { id: id('t'), title: 'Book extra tables', dueOn: dayOn(-5), done: true, assignee: 'Alan Turing' },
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
          position('Electronics bench', 2, [p(1)], ['Supervisor']),
          position('Textiles', 1, [p(5)]),
          position('Reception', 1, [], [], true),
        ]),
        shift('repair', 'Afternoon', repair, '12:30', '15:00', [
          position('Electronics bench', 2, [], ['Supervisor']),
          position('Textiles', 1, []),
          position('Reception', 1, [], [], true),
        ]),
      ],
      tasks: [{ id: id('t'), title: 'Restock fuses', dueOn: dayOn(repair - 1), done: false, assignee: 'Hedy Lamarr' }],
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
        shift('tour', 'Tour guides', tour, '12:00', '14:00', [position('Guide', 2, [p(3), p(6)])]),
        shift('tour', 'Tour guides', tour, '14:00', '16:00', [position('Guide', 2, [p(2)])]),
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
          position('Printer supervisor', 2, [], ['Supervisor']),
          position('CAD helper', 2, [p(6)], ['Trainee']),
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
          position('Laser cutter', 1, [p(1)], ['Supervisor']),
          position('Helper', 2, [p(4), p(5)]),
        ]),
        shift('xmas', 'Bar', xmas, '18:00', '22:00', [position('Bar', 2, [p(2)])]),
      ],
      tasks: [],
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
        shift('halloween', 'Soldering', -36, '18:00', '21:00', [position('Supervisor', 2, [ME, p(3)], ['Supervisor'])]),
      ],
      tasks: [],
    },
  ];
}

export const initialEvents = seed;

// ---- Rules -------------------------------------------------------------------------------------------------------

export const roleOf = (persona: Persona) => (persona === 'trainee' ? 'Trainee' : 'Supervisor');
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
  | { kind: 'in-shift' }
  | { kind: 'closed' };

/** Whether the viewer can take a place in a position, and why not. */
export function joinState(event: ProtoEvent, shift: Shift, position: Position, persona: Persona): JoinState {
  if (isMine(position)) return { kind: 'mine' };
  if (event.status !== 'confirmed' || ended(shift)) return { kind: 'closed' };
  if (free(position) === 0) return { kind: 'full' };
  if (position.roles.length > 0 && !position.roles.includes(roleOf(persona)))
    return { kind: 'role', roles: position.roles };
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

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
