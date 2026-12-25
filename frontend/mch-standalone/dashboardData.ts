// PROTOTYPE: made-up answers of the API for the dashboard, so that the app's own tiles can be shown without a server.
import { QueryClient } from '@tanstack/react-query';
import { setApiTransport } from '../src/api/http-client';
import {
  PermissionId,
  type EventParticipation,
  type PersonalDashboard,
  type PersonalOrder,
  type PersonalRecentJob,
  type WorkingGroupNote,
  type WorkingGroupStatusItem,
  type WorkingGroupTodo,
} from '../src/api/generated/models';
import { authQueryKey } from '../src/features/auth/auth';
import { ownLabRulesOptions, personalDashboardOptions } from '../src/features/dashboard/queries';
import { eventKeys } from '../src/features/events/queries';
import { participationFixture } from '../src/features/events/testData';
import { workingGroupKeys } from '../src/features/workinggroups/queries';
import { currentUserFixture, fixturePersonId } from '../src/test/fixtures';
import { canSet, GROUPS, ME, progressOf, type Machine, type Plan } from './model';

const DAY = 86_400_000;
/** Today plus some days, at an hour in Vienna (winter time) */
export const at = (days: number, hour = 12) => {
  const date = new Date(Date.now() + days * DAY);
  date.setUTCHours(hour - 1, 0, 0, 0);
  return date.toISOString();
};
const dateOnly = (days: number) => at(days).slice(0, 10);
const id = (n: number) => `0192f6f8-743e-7c77-a349-cd07c3e8${n.toString(16).padStart(4, '0')}`;
const groupId = (name: string) => id(0x100 + GROUPS.indexOf(name));

const order = (n: number, itemSummary: string, days: number, net: string, open = '0.00'): PersonalOrder => ({
  id: id(0x200 + n), reference: `ORD-2026-0${n}`, status: 'finalized', createdAt: at(days), itemSummary, itemCount: 1, netCharge: net,
  outstandingAmount: open, settlementState: open === '0.00' ? 'paid' : 'unpaid', invoiced: false, payable: open !== '0.00',
});
const unpaid = order(418, 'Gearbox housing', -3, '6.40', '6.40');
const job = (n: number, title: string, machineName: string, days: number, status: PersonalRecentJob['status'], price: string | null, orderReference: string | null): PersonalRecentJob => ({
  id: id(0x300 + n), displayId: `J-${n}`, title, machineName, startedAt: at(days, 13), endedAt: at(days, 16), status, price, own: true,
  billingState: orderReference ? 'on_order' : status === 'failed' ? 'nothing_to_bill' : 'not_on_order', orderReference,
});

export const personal: PersonalDashboard = {
  person: { firstName: ME.split(' ')[0], memberSince: '2024-10-01T00:00:00Z' },
  staffing: {
    kind: 'supervisor',
    semester: { periodId: id(1), name: 'Winter semester', startsOn: '2026-10-01', endsOn: '2027-01-31', signUpBy: '2027-01-15' },
    minimum: 4, minimumSource: 'membership', traineeThreshold: 3, warningWindowDays: 14, staffed: 3, booked: 1, staffedAsTrainee: 0,
    status: 'fulfilled', missing: 0, nextOpenPlace: null, nextOpenDay: null,
  },
  comingUp: [
    { kind: 'open_day', id: id(2), openDayId: id(3), periodId: id(1), title: 'Open day', startsAt: at(13, 14), endsAt: at(13, 18), shortStaffed: false },
    { kind: 'event_shift', id: id(4), eventId: id(5), title: 'Laser workshop · Help at the machine', startsAt: at(20, 16), endsAt: at(20, 19) },
  ],
  statistics: {
    openDaysStaffed: 11, openDayHours: 44, eventShifts: 3, eventShiftHours: 9.5, lastStaffedAt: at(-8), memberSince: '2024-10-01T00:00:00Z',
    membership: { membership: 'supervisor', since: '2025-03-01T00:00:00Z' },
    jobs: {
      jobs: 47, successfulJobs: 39, failedJobs: 6, finishedJobs: 45, successRate: 87, materialGrams: 2840, machineSeconds: 612_000,
      favouriteMachine: { name: 'Bambulab X1C 01', jobs: 24 },
      machines: [{ name: 'Bambulab X1C 01', machineSeconds: 352_000, jobs: 24 }, { name: 'Muse A3 Lasercutter', machineSeconds: 41_000, jobs: 12 }],
      materials: [
        { name: 'PLA', dimension: 'mass', amount: 2210, jobs: 26 },
        { name: 'Plywood', dimension: 'area', amount: 14_200, jobs: 12 },
        { name: 'PETG', dimension: 'mass', amount: 630, jobs: 7 },
      ],
      jobsPerMonth: [{ month: '2026-12', jobs: 5 }],
    },
  },
  balance: {
    unpaidOrders: [unpaid],
    unbilledJobs: [{ id: id(0x300 + 1284), displayId: 'J-1284', title: 'Cable clips', machineName: 'Bambulab X1C 01', startedAt: at(-1), price: '1.20' }],
    unpaidOrdersTotal: '6.40', unbilledJobsTotal: '1.20', total: '7.60',
  },
  recentJobs: [
    job(1284, 'Cable clips', 'Bambulab X1C 01', -1, 'successful', '1.20', null),
    job(1271, 'Gearbox housing', 'Bambulab X1C 02', -3, 'successful', '6.40', unpaid.reference),
    job(1266, 'Name tags', 'Muse A3 Lasercutter', -6, 'failed', '0.00', null),
  ],
  recentOrders: [unpaid, order(402, 'Plywood 3 mm', -10, '4.50'), order(377, 'PLA Basic Black', -24, '18.90')],
};

export const notes: WorkingGroupNote[] = [
  { id: id(0x401), public: true, text: 'The makerspace is closed until 6 January. Members can still come in.', createdAt: at(-3), author: { personId: id(0x501), displayName: 'Jana Lehner' }, canDelete: true },
  { id: id(0x402), public: false, groupId: groupId('3D printing'), groupName: '3D printing', text: 'New PETG is in the lower drawer.', createdAt: at(-5), author: { personId: id(0x502), displayName: 'Alex Brunner' }, canDelete: true },
];

export const pinnedEvent: EventParticipation = {
  ...participationFixture(),
  eventId: id(5), eventName: 'Laser workshop', eventPinned: true, location: 'Workshop', sessions: [],
  shifts: participationFixture().shifts.map((shift) => ({ ...shift, startsAt: at(20, 16), endsAt: at(20, 19) })),
};

/** What the app knows today: one of four words per machine, without who is using it */
const todayStatus = (m: Machine, manager: boolean): WorkingGroupStatusItem => ({
  kind: m.place ? 'place' : 'machine', id: m.id, name: m.name, canChange: canSet(m, manager),
  group: m.group ? { id: groupId(m.group), name: m.group } : undefined,
  status: m.use === 'yes' ? 'ok' : m.use === 'limits' ? 'limited' : m.why === 'maintenance' ? 'maintenance' : 'out_of_order',
  note: m.note, until: m.id === 'laser' ? '2027-01-08' : m.id === 'uv' ? '2026-12-26' : undefined, changedAt: at(m.id === 'laser' ? -6 : -1),
  changedBy: m.setBy ? { personId: id(0x501), displayName: m.setBy.split(',')[0] } : undefined,
  daysNotOkLast90: m.off.reduce((sum, [, length]) => sum + length, 0),
});
const todo = (key: string, title: string, days: number, machineName?: string): WorkingGroupTodo => ({
  id: key, groupId: groupId('3D printing'), groupName: '3D printing', title, dueOn: dateOnly(days), columnId: id(6), machineName, done: false, isMine: true,
  assignee: { personId: fixturePersonId, displayName: ME }, commentCount: 0, version: 1, createdAt: at(-20), updatedAt: at(-20),
});

/** A client that already holds every answer; what is not in it is refused, so nothing leaves the page. */
export function dashboardClient(machines: Machine[], plans: Plan[], manager: boolean) {
  const answer = (body: unknown, status: number) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  setApiTransport((url) =>
    url.includes('/auth/activity') ? answer(currentUserFixture().session, 200) : answer({ code: 'prototype', message: 'This is only a prototype, nothing is saved here.' }, 400),
  );
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchOnWindowFocus: false } } });
  const user = currentUserFixture([
    PermissionId.working_groupsread, PermissionId.eventsread, PermissionId.open_daysread, PermissionId.open_dayssignup, PermissionId.ordersread,
    PermissionId.paymentsread, PermissionId.paymentsrecord, ...(manager ? [PermissionId.working_groupsmanage] : []),
  ]);
  client.setQueryData(authQueryKey, user);
  client.setQueryData(personalDashboardOptions.queryKey, personal);
  client.setQueryData(ownLabRulesOptions.queryKey, { ...user.laborordnungStatus, actionRequired: false });
  client.setQueryData(eventKeys.upcoming, { items: [pinnedEvent] });
  client.setQueryData(workingGroupKeys.list(), {
    items: GROUPS.map((name) => ({ id: groupId(name), name, description: '', memberCount: 4, machineCount: 3, isMember: name === '3D printing', isLead: false })),
  });
  client.setQueryData(workingGroupKeys.notes(undefined), { items: notes });
  client.setQueryData(workingGroupKeys.tickets(), { items: [] });
  client.setQueryData(workingGroupKeys.todos(), {
    items: [
      todo('course', 'Prepare the soldering course', 3),
      ...plans.filter((p) => p.who === ME && progressOf(p).days <= 7).map((p) => todo(p.id, p.task, progressOf(p).days, machines.find((m) => m.id === p.machine)?.name)),
    ],
  });
  client.setQueryData(workingGroupKeys.status(), { items: machines.filter((m) => !m.retired).map((m) => todayStatus(m, manager)) });
  return client;
}
