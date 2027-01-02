import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import type {
  FilamentSpool,
  Machine,
  MachineActivity,
  MaintenancePlan,
  PrinterLiveStatusTray,
  PrinterProfile,
  WorkingGroupStatusItem,
  WorkingGroupTicket,
} from '../../api/generated/models';
import { fixturePersonId, otherPersonId } from '../../test/fixtures';
import { server } from '../../test/server';
import {
  assignmentId,
  laserProcessId,
  liveStatusOf,
  machineOf,
  now,
  processes,
  quietMachine,
  tray,
} from '../machinelogbook/printerTestData';

// A small workshop for the tests of the machine pages: two groups, a printer that prints, a broken laser, a room.

export const ada = { personId: fixturePersonId, displayName: 'Ada Lovelace' };
export const grace = { personId: otherPersonId, displayName: 'Grace Hopper' };
export const printing = { id: '0192f6f8-743e-7c77-a349-cd07c3e8e001', name: 'Printing' };
export const wood = { id: '0192f6f8-743e-7c77-a349-cd07c3e8e002', name: 'Woodworking' };
export const runId = '0192f6f8-743e-7c77-a349-cd07c3e8d001';
const laserProcess = processes.find((process) => process.id === laserProcessId)!;

export const bambu = machineOf('0192f6f8-743e-7c77-a349-cd07c3e8c002', 'Bambu H2D', { workingGroup: printing });
export const laser = machineOf('0192f6f8-743e-7c77-a349-cd07c3e8c001', 'Laser cutter', {
  process: laserProcess,
  workingGroup: wood,
  condition: { status: 'out_of_order', note: 'The pump is broken', until: '2026-12-03' },
});
export const mill = machineOf('0192f6f8-743e-7c77-a349-cd07c3e8c004', 'CNC mill', { process: laserProcess });
export const oldSaw = machineOf('0192f6f8-743e-7c77-a349-cd07c3e8c003', 'Old saw', {
  process: laserProcess,
  status: 'retired',
});
export const booth: WorkingGroupStatusItem = {
  kind: 'place',
  id: '0192f6f8-743e-7c77-a349-cd07c3e8c010',
  name: 'Paint booth',
  group: wood,
  status: 'ok',
  daysNotOkLast90: 0,
  canChange: false,
};

export const planOf = (over: Partial<MaintenancePlan> = {}): MaintenancePlan => ({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8a101',
  machineId: bambu.id,
  machineName: bambu.name,
  workingGroup: printing,
  task: 'Grease the screws',
  everyDays: 30,
  steps: [],
  blocksUse: true,
  aheadDays: 7,
  due: { state: 'late', by: 'days', days: -2, used: 32, limit: 30 },
  records: [],
  isMine: false,
  canChange: true,
  version: 3,
  ...over,
});

export const ticketOf = (over: Partial<WorkingGroupTicket> = {}): WorkingGroupTicket => ({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8d101',
  groupId: printing.id,
  groupName: printing.name,
  machineId: bambu.id,
  machineName: bambu.name,
  kind: 'problem',
  subject: 'The door is loose',
  body: '',
  status: 'new',
  author: grace,
  followerCount: 0,
  isFollowing: false,
  isMine: false,
  commentCount: 0,
  inside: true,
  version: 2,
  createdAt: now,
  updatedAt: now,
  ...over,
});

export const profile: PrinterProfile = {
  machineId: bambu.id,
  machineName: bambu.name,
  enabled: true,
  model: null,
  nozzleCount: 1,
  version: 4,
  createdAt: now,
  updatedAt: now,
  inputUnits: [
    {
      id: 'unit-1',
      machineId: bambu.id,
      name: 'AMS 1',
      enabled: true,
      position: 0,
      nozzle: null,
      nozzleIndex: 1,
      externalIdentifier: '0',
      version: 1,
    },
  ],
  slots: [
    {
      id: 'slot-1',
      machineId: bambu.id,
      inputUnitId: 'unit-1',
      inputUnitName: 'AMS 1',
      name: 'Slot 1',
      position: 0,
      nozzleIndex: 1,
      externalIdentifier: '1',
      status: 'available',
      version: 1,
    },
  ],
};
export const withSlot = (over: Partial<PrinterProfile['slots'][number]>): PrinterProfile => ({
  ...profile,
  slots: [{ ...profile.slots[0], ...over }],
});

export const spoolOf = (over: Partial<FilamentSpool> = {}): FilamentSpool =>
  ({
    id: 'spool-1',
    displayId: 'S-0001',
    kind: 'standard',
    status: 'in_stock',
    fillNumber: 1,
    initialQuantity: '1000.000',
    remainingQuantity: '850.000',
    unit: 'g',
    materialName: 'PLA Black',
    materialTypeName: 'PLA',
    colorName: 'Black',
    colorHex: '#111111',
    mounted: false,
    lifecycle: 'active',
    identifiers: [],
    acceptedReading: null,
    attention: [],
    version: 1,
    createdAt: now,
    updatedAt: now,
    ...over,
  }) as unknown as FilamentSpool;

/** What the printer reads in the first slot. */
export const reads = (over: Partial<PrinterLiveStatusTray>) =>
  tray('1', { materialType: 'PLA', subBrand: 'PLA Basic', colorHex: '111111', rfid: true, empty: false, ...over });

export interface World {
  machines?: Machine[];
  activity?: Partial<Record<string, Partial<MachineActivity>>>;
  places?: WorkingGroupStatusItem[];
  /** Machines the caller may change as a member of their group. */
  mayChange?: string[];
  tickets?: WorkingGroupTicket[];
  plans?: MaintenancePlan[];
  profile?: PrinterProfile | null;
  tray?: PrinterLiveStatusTray;
  spools?: FilamentSpool[];
}

/** Answers everything the machine pages read; returns what was asked, as "GET /machines". */
export function serveWorld(world: World = {}) {
  const machines = world.machines ?? [bambu, laser, mill, oldSaw];
  const page = <T>(items: T[]) => HttpResponse.json({ items, page: 1, pageSize: 100, total: items.length });
  const connector = { runtimeState: 'connected', lastHeartbeatAt: new Date().toISOString() };
  const asked: string[] = [];
  server.events.removeAllListeners();
  server.events.on('request:start', ({ request }) => {
    asked.push(`${request.method} ${new URL(request.url).pathname.replace(/^.*\/api\/v1/, '')}`);
  });
  server.use(
    http.get('*/api/v1/machines', () => page(machines)),
    http.get('*/api/v1/processes', () => HttpResponse.json({ items: processes })),
    http.get('*/api/v1/machine-logbook/machine-activity', () =>
      HttpResponse.json({
        items: machines.map((machine) => ({
          machineId: machine.id,
          availability: 'available',
          ...(machine.id === bambu.id && world.tray ? { connector } : {}),
          ...world.activity?.[machine.id],
        })),
      }),
    ),
    http.get('*/api/v1/machine-logbook/work-items', () => page([])),
    http.get('*/api/v1/machine-runs', () => page([])),
    ...machines.flatMap((machine) => [
      http.get(`*/api/v1/machines/${machine.id}`, () => HttpResponse.json(machine)),
      http.get(`*/api/v1/machines/${machine.id}/printer`, () =>
        machine.id === bambu.id && world.profile !== null
          ? HttpResponse.json(world.profile ?? profile)
          : HttpResponse.json({ code: 'not_found' }, { status: 404 }),
      ),
    ]),
    http.get(`*/api/v1/machines/${bambu.id}/printer/live-status`, () =>
      world.tray
        ? HttpResponse.json({
            ...liveStatusOf({
              units: [
                {
                  externalId: '0',
                  kind: 'ams',
                  label: 'AMS 1',
                  humidityPercent: null,
                  temperatureC: null,
                  trays: [world.tray],
                },
              ],
            }),
            machineId: bambu.id,
            assignmentId,
          })
        : HttpResponse.json({ code: 'not_found' }, { status: 404 }),
    ),
    http.get('*/api/v1/machine-maintenance', ({ request }) => {
      const machineId = new URL(request.url).searchParams.get('machineId');
      return HttpResponse.json({
        items: (world.plans ?? []).filter((plan) => !machineId || plan.machineId === machineId),
      });
    }),
    http.get('*/api/v1/working-groups', () =>
      HttpResponse.json({ items: [printing, wood].map((group) => ({ ...group, description: '', memberCount: 1 })) }),
    ),
    http.get(`*/api/v1/working-groups/${printing.id}`, () =>
      HttpResponse.json({ ...printing, members: [ada, grace], machines: [], places: [], columns: [] }),
    ),
    http.get('*/api/v1/working-group-status', () =>
      HttpResponse.json({
        items: [
          ...machines
            .filter((machine) => machine.status === 'active')
            .map((machine) => ({
              kind: 'machine',
              id: machine.id,
              name: machine.name,
              group: machine.workingGroup,
              ...machine.condition,
              daysNotOkLast90: 0,
              canChange: Boolean(world.mayChange?.includes(machine.id)),
            })),
          ...(world.places ?? [booth]),
        ],
      }),
    ),
    http.get('*/api/v1/working-group-tickets', () => HttpResponse.json({ items: world.tickets ?? [] })),
    http.get('*/api/v1/filament-spools', ({ request }) => {
      const mounted = new URL(request.url).searchParams.get('mounted');
      return page((world.spools ?? []).filter((spool) => !mounted || String(spool.mounted) === mounted));
    }),
    ...quietMachine(),
  );
  return asked;
}

/** Whether the detail panel fits beside the list; the tests start out narrow. */
export const wideScreen = (matches: boolean) =>
  vi.mocked(window.matchMedia).mockImplementation((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
