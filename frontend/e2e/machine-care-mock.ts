import type {
  Machine,
  MachineHistory,
  MachineHours,
  MaintenancePlan,
  WorkingGroup,
  WorkingGroupMember,
  WorkingGroupStatusItem,
  WorkingGroupSummary,
  WorkingGroupTicket,
} from '../src/api/generated/models';

/**
 * Hours, history, maintenance and tickets of the machines, and the working group that looks after them. The state is
 * empty until a spec fills it with `careExample`; without it the endpoints answer with empty lists.
 */
export interface CareState {
  plans: MaintenancePlan[];
  tickets: WorkingGroupTicket[];
  group: WorkingGroup | null;
  places: WorkingGroupStatusItem[];
  hours: MachineHours;
  history: MachineHistory;
}

const care = (n: number) => `0192f6f8-743e-7c77-a349-cd07c3e9${String(n).padStart(4, '0')}`;
export const careIds = { group: care(1), column: care(2), place: care(3), plan: care(10), ticket: care(20) };
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

export const emptyCare = (): CareState => ({
  plans: [],
  tickets: [],
  group: null,
  places: [],
  hours: { hours: 0, runHours: 0 },
  history: { items: [], windowStart: daysAgo(90), periods: [] },
});

/** A working group with two machines and a room, one open problem, and maintenance that is late, soon and later. */
export function careExample(me: string, printer: Machine, laser: Machine): CareState {
  const alex: WorkingGroupMember = { personId: care(30), displayName: 'Alex Brunner', isLead: true };
  const ada: WorkingGroupMember = { personId: me, displayName: 'Ada Lovelace', isLead: false };
  const group: WorkingGroup = {
    id: careIds.group,
    name: '3D printing',
    description: 'Printers and everything around them',
    lead: alex,
    memberCount: 2,
    machineCount: 2,
    isMember: true,
    isLead: false,
    openTicketCount: 1,
    openTodoCount: 0,
    version: 1,
    members: [alex, ada],
    machines: [
      { id: printer.id, name: printer.name },
      { id: laser.id, name: laser.name },
    ],
    places: [{ id: careIds.place, name: 'Paint booth' }],
    columns: [{ id: careIds.column, name: 'To do' }],
    canEdit: true,
    canManage: true,
  };
  const plan = (n: number, values: Partial<MaintenancePlan>): MaintenancePlan => ({
    id: care(10 + n),
    machineId: printer.id,
    machineName: printer.name,
    workingGroup: { id: group.id, name: group.name },
    task: 'Clean the rods',
    everyDays: 30,
    steps: [],
    blocksUse: true,
    aheadDays: 7,
    due: { state: 'later', by: 'days', days: 20, used: 10, limit: 30 },
    records: [],
    isMine: false,
    canChange: true,
    version: 1,
    ...values,
  });
  return {
    group,
    places: [
      {
        kind: 'place',
        id: careIds.place,
        name: 'Paint booth',
        canChange: true,
        group: { id: group.id, name: group.name },
        status: 'limited',
        note: 'The fan only runs on one side',
        daysNotOkLast90: 4,
      },
    ],
    plans: [
      plan(0, {
        task: 'Grease the Z screws',
        everyRunHours: 200,
        steps: ['Move the bed down', 'Wipe off the old grease', 'Put new grease on all three screws'],
        minutes: 20,
        part: 'Lithium grease',
        assignee: ada,
        isMine: true,
        due: { state: 'late', by: 'run_hours', days: -2, used: 208, limit: 200 },
        records: [
          { id: care(40), kind: 'maintenance', at: daysAgo(62), note: 'A lot of dust on the left screw', person: alex },
        ],
      }),
      plan(1, {
        machineId: laser.id,
        machineName: laser.name,
        task: 'Clean the lenses',
        blocksUse: false,
        due: { state: 'soon', by: 'days', days: 4, used: 26, limit: 30 },
      }),
      plan(2, {
        task: 'Replace the carbon filter',
        everyDays: 180,
        due: { state: 'later', by: 'days', days: 96, used: 84, limit: 180 },
      }),
    ],
    tickets: [
      {
        id: careIds.ticket,
        groupId: group.id,
        groupName: group.name,
        machineId: printer.id,
        machineName: printer.name,
        kind: 'problem',
        subject: 'The door does not close any more',
        body: '',
        useStatus: 'limited',
        status: 'new',
        author: alex,
        followerCount: 1,
        isFollowing: false,
        isMine: false,
        commentCount: 0,
        inside: true,
        version: 1,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(1),
      },
    ],
    hours: { hours: 1312.4, runHours: 208.2, reading: { hours: 1250, readAt: daysAgo(18) } },
    history: {
      windowStart: daysAgo(90),
      periods: [
        { from: daysAgo(63), to: daysAgo(60), status: 'out_of_order' },
        { from: daysAgo(20), to: daysAgo(14), status: 'limited' },
      ],
      items: [
        { id: care(50), kind: 'hours', at: daysAgo(18), text: '', hours: 1250, person: ada },
        { id: care(51), kind: 'status', at: daysAgo(60), text: '', status: 'ok', person: alex },
        { id: care(52), kind: 'maintenance', at: daysAgo(62), text: 'Grease the Z screws', person: alex, hours: 1010 },
        { id: care(53), kind: 'printer', at: daysAgo(63), text: 'Filament is stuck in the AMS' },
        { id: care(54), kind: 'status', at: daysAgo(63), text: 'Filament stuck', status: 'out_of_order', person: alex },
        { id: care(55), kind: 'repair', at: daysAgo(80), text: 'New nozzle', note: '0.4 mm hardened', person: ada },
      ],
    },
  };
}

const summaryOf = (group: WorkingGroup): WorkingGroupSummary => ({
  id: group.id,
  name: group.name,
  description: group.description,
  lead: group.lead,
  memberCount: group.memberCount,
  machineCount: group.machineCount,
  isMember: group.isMember,
  isLead: group.isLead,
  openTicketCount: group.openTicketCount,
  openTodoCount: group.openTodoCount,
});

/** Answers these endpoints, or returns undefined for any other request. Changes are recorded by the caller. */
export function careMock(
  state: CareState,
  machines: readonly Machine[],
  method: string,
  path: string,
  params: URLSearchParams,
): { body: unknown; status?: number } | undefined {
  const get = method === 'GET';
  if (path === '/api/v1/machine-maintenance' && get) {
    const machineId = params.get('machineId');
    return { body: { items: state.plans.filter((plan) => !machineId || plan.machineId === machineId) } };
  }
  const plan = path.match(/^\/api\/v1\/machine-maintenance\/([^/]+)(\/start|\/done|\/stop)?$/);
  if (plan && !get) {
    const found = state.plans.find((item) => item.id === plan[1]);
    if (!found) return { body: {}, status: 404 };
    if (method === 'DELETE') {
      state.plans = state.plans.filter((item) => item !== found);
      return { body: undefined, status: 204 };
    }
    const next: MaintenancePlan = {
      ...found,
      working: plan[2] === '/start' ? { since: new Date().toISOString(), person: found.assignee } : undefined,
      due: plan[2] === '/done' ? { state: 'later', by: 'days', days: 30, used: 0, limit: 30 } : found.due,
      version: found.version + 1,
    };
    state.plans = state.plans.map((item) => (item === found ? next : item));
    return { body: next };
  }
  if (/^\/api\/v1\/machines\/[^/]+\/hours$/.test(path)) return { body: state.hours };
  if (/^\/api\/v1\/machines\/[^/]+\/history$/.test(path) && get) return { body: state.history };
  if (/^\/api\/v1\/machines\/[^/]+\/working-group$/.test(path)) return { body: undefined, status: 204 };
  if (path === '/api/v1/working-groups' && get) return { body: { items: state.group ? [summaryOf(state.group)] : [] } };
  if (path === '/api/v1/working-group-status' && get) {
    const group = state.group && { id: state.group.id, name: state.group.name };
    return {
      body: {
        items: [
          ...machines
            .filter((machine) => machine.status === 'active')
            .map((machine): WorkingGroupStatusItem => ({
              kind: 'machine',
              id: machine.id,
              name: machine.name,
              canChange: true,
              ...(machine.workingGroup && group ? { group } : {}),
              ...machine.condition,
              daysNotOkLast90: 0,
            })),
          ...state.places,
        ],
      },
    };
  }
  if (path === '/api/v1/working-group-tickets') {
    return get ? { body: { items: state.tickets, truncated: false } } : { body: state.tickets[0] ?? {}, status: 201 };
  }
  if (path === '/api/v1/working-group-todos' && get) return { body: { items: [] } };
  if (path === '/api/v1/working-group-notes' && get) return { body: { items: [] } };
  if (state.group && path === `/api/v1/working-groups/${state.group.id}` && get) return { body: state.group };
  if (state.group && /^\/api\/v1\/working-groups\/[^/]+\/places\/[^/]+$/.test(path) && method === 'PUT') {
    return { body: state.group };
  }
  if (/^\/api\/v1\/working-groups\/[^/]+\/activity$/.test(path) && get) return { body: { items: [] } };
  return undefined;
}
