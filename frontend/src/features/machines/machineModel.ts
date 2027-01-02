import type {
  ItemIcon,
  Machine,
  MachineActivity,
  MachineCondition,
  MachineConnectorState,
  MachineCurrentItem,
  MachineHistoryEntry,
  MaintenancePlan,
  WorkingGroupPerson,
  WorkingGroupStatusItem,
  WorkingGroupTicket,
  WorkItem,
} from '../../api/generated/models';
import { apiErrorCode } from '../../api/http-client';
import { formatDuration, formatRelative } from '../machinelogbook/shared/format';
import { currentItemName } from '../machinelogbook/shared/status';
import { backAround } from '../workinggroups/statusModel';
import { plural } from '../workinggroups/taskModel';
import { taskErrorText } from '../workinggroups/useWgMutation';

const ART_WORDS: [ItemIcon, RegExp][] = [
  ['laser', /laser/],
  ['embroidery', /embroid|stick|sewing|näh/],
  ['scanner', /scan/],
  ['printer_open', /prusa/],
  ['printer_closed', /bambu|3d|fdm|filament/],
  ['vinyl_cutter', /vinyl|plott|cutter/],
  ['screen_printing', /screen|sieb/],
  ['uv_printer', /\buv\b/],
  ['heat_press', /heat|press|transfer|dtf/],
  ['drill', /drill|bohr/],
  ['lathe', /metal|mill|lathe|cnc|fräs|dreh|weld|schwei/],
];

export const ART_LABELS: Record<ItemIcon, string> = {
  shelf: 'Shelf',
  cupboard: 'Cupboard',
  computer: 'Computer',
  sewing: 'Sewing',
  photo: 'Photos',
  table: 'Meeting table',
  sofa: 'Sofa',
  coffee: 'Coffee',
  sink: 'Sink',
  room: 'Room',
  drawers: 'Drawers',
  toolbox: 'Toolbox',
  saw: 'Saw',
  vacuum: 'Vacuum cleaner',
  oven: 'Oven',
  machine: 'Other machine',
  resin_printer: 'Resin printer',
  paper_printer: 'Paper printer',
  measuring: 'Measuring device',
  workbench: 'Workbench',
  desk_pcs: 'Desk with PCs',
  printer_rack: '3D printing rack',
  materials: 'Materials',
  box: 'Box',
  soldering: 'Soldering station',
  woodworking: 'Woodworking',
  painting: 'Painting',
  bicycle: 'Bicycles',
  waste: 'Waste',
  printer_closed: '3D printer, closed',
  printer_open: '3D printer, open',
  laser: 'Laser cutter',
  vinyl_cutter: 'Vinyl cutter',
  embroidery: 'Embroidery machine',
  scanner: '3D scanner',
  drill: 'Drill press',
  heat_press: 'Heat press',
  screen_printing: 'Screen printing',
  uv_printer: 'UV printer',
  lathe: 'Lathe',
};
export const ART_GROUPS: { title: string; arts: ItemIcon[] }[] = [
  {
    title: 'Machines',
    arts: [
      'printer_closed',
      'printer_open',
      'resin_printer',
      'laser',
      'vinyl_cutter',
      'uv_printer',
      'paper_printer',
      'embroidery',
      'sewing',
      'scanner',
      'heat_press',
      'screen_printing',
      'drill',
      'saw',
      'lathe',
      'measuring',
      'oven',
      'vacuum',
      'machine',
    ],
  },
  {
    title: 'Furniture and storage',
    arts: [
      'workbench',
      'desk_pcs',
      'computer',
      'table',
      'cupboard',
      'shelf',
      'printer_rack',
      'drawers',
      'materials',
      'box',
      'toolbox',
      'sofa',
    ],
  },
  {
    title: 'Areas',
    arts: ['room', 'soldering', 'woodworking', 'painting', 'bicycle', 'photo', 'coffee', 'sink', 'waste'],
  },
];

const PLACE_WORDS: [ItemIcon, RegExp][] = [
  ['printer_rack', /print.*rack|rack.*print|drucker.*regal/],
  ['workbench', /bench|werkbank/],
  ['soldering', /solder|löt|electronic|elektronik/],
  ['desk_pcs', /\bpcs\b|computers|desks?\b/],
  ['computer', /\bpc\b|computer|laptop/],
  ['cupboard', /cupboard|cabinet|locker|schrank|closet/],
  ['drawers', /drawer|schublade/],
  ['toolbox', /tool|werkzeug/],
  ['bicycle', /bike|bicycle|fahrrad/],
  ['shelf', /shelf|shelves|rack|regal|storage|lager/],
  ['materials', /material|sheets|stock/],
  ['painting', /paint|spray|\black/],
  ['woodworking', /wood|holz/],
  ['sewing', /sewing|textile|näh/],
  ['photo', /photo|foto/],
  ['coffee', /coffee|kitchen|kaffee|küche/],
  ['sink', /sink|wash|wasch/],
  ['waste', /waste|trash|recycl|müll/],
  ['sofa', /sofa|lounge|couch/],
  ['table', /table|meeting|tisch/],
  ['box', /\bbox|crate|kiste/],
];
const MORE_MACHINES: [ItemIcon, RegExp][] = [
  ['soldering', /solder|hot air|löt/],
  ['resin_printer', /resin|\bsla\b/],
  ['saw', /\bsaw|säge/],
  ['vacuum', /vacuum|\bdust|saug/],
  ['measuring', /oscillo|multimeter|measur/],
  ['oven', /oven|kiln|dryer|ofen/],
  ['sewing', /sewing|overlock|näh/],
];
/** The drawing of a place, found by the words in its name; a door when none fits. */
export const placeArtOf = (name: string): ItemIcon =>
  PLACE_WORDS.find(([, words]) => words.test(name.toLowerCase()))?.[0] ?? 'room';

/** The drawing of a machine, found by the words in its name and process; a plain machine when none fits. */
export function artOf(name: string, process?: Machine['process']): ItemIcon {
  for (const text of [name, process?.name ?? '']) {
    const found = [...MORE_MACHINES, ...ART_WORDS].find(([, words]) => words.test(text.toLowerCase()));
    if (found) return found[0];
  }
  return process?.integration === 'fdm_printer' ? 'printer_closed' : 'machine';
}

/** What a machine or place is to somebody who wants to use it. */
export type MachineState = 'free' | 'running' | 'limited' | 'maintenance' | 'out_of_order' | 'check' | 'retired';

export const STATE_TEXT: Record<MachineState, string> = {
  free: 'Free',
  running: 'In use',
  limited: 'With limits',
  maintenance: 'Maintenance',
  out_of_order: 'Out of order',
  check: 'Still running?',
  retired: 'Retired',
};

/** A machine, or a place such as a room, with everything the lists and panels say about it. */
export interface MachineItem {
  kind: 'machine' | 'place';
  id: string;
  name: string;
  /** The process of a machine, "Place" for a place. */
  what: string;
  art: ItemIcon;
  group?: { id: string; name: string };
  condition: MachineCondition;
  state: MachineState;
  /** Whether the caller may set its status and work on its maintenance. */
  canChange: boolean;
  changedBy?: WorkingGroupPerson;
  current?: NonNullable<MachineCurrentItem>;
  progress?: number;
  connector?: NonNullable<MachineConnectorState>;
  lastJobAt?: string;
  /** Absent for a place. */
  machine?: Machine;
  /** What is set on a place, and absent for a machine; without an icon the drawing follows the name. */
  place?: { icon: ItemIcon | null };
}

// A connector that has been silent for longer than this does not know whether a print still runs; the API uses the
// same limit before it lets somebody end such a run.
const CONNECTOR_SILENT_MS = 90_000;

export function connectorSilent(connector: MachineConnectorState | undefined, now: number): boolean {
  if (!connector) return false;
  return !connector.lastHeartbeatAt || now - new Date(connector.lastHeartbeatAt).getTime() > CONNECTOR_SILENT_MS;
}

/** The run should be over and the printer no longer says anything about it, or its connector has forgotten it. */
const isOverdue = (activity: MachineActivity | undefined, now: number) =>
  Boolean(
    activity?.current?.endsAt &&
    new Date(activity.current.endsAt).getTime() < now &&
    (activity.current.silent || connectorSilent(activity.connector, now)),
  );

function stateOf(machine: Machine, activity: MachineActivity | undefined, now: number): MachineState {
  if (machine.status === 'retired') return 'retired';
  const { status } = machine.condition;
  if (status === 'maintenance' || status === 'out_of_order') return status;
  if (isOverdue(activity, now)) return 'check';
  if (activity?.current || activity?.availability === 'in_use') return 'running';
  return status === 'limited' ? 'limited' : 'free';
}

export function machineItem(
  machine: Machine,
  known: {
    activity?: MachineActivity;
    status?: WorkingGroupStatusItem;
    /** The running job or run, which knows how far it is. */
    work?: WorkItem;
    /** The caller manages machines or working groups. */
    manages: boolean;
    now: number;
  },
): MachineItem {
  const { activity, status, work, manages, now } = known;
  return {
    kind: 'machine',
    id: machine.id,
    name: machine.name,
    what: machine.process.name,
    art: machine.icon ?? artOf(machine.name, machine.process),
    group: machine.workingGroup ?? undefined,
    condition: machine.condition,
    state: stateOf(machine, activity, now),
    canChange: machine.status !== 'retired' && (manages || Boolean(status?.canChange)),
    changedBy: status?.changedBy,
    current: activity?.current ?? undefined,
    progress: activity?.current ? progressOf(activity.current, work, now) : undefined,
    connector: activity?.connector ?? undefined,
    lastJobAt: activity?.lastJobStartedAt ?? undefined,
    machine,
  };
}

/** How far the current item is, 0 to 100: as reported, else from its planned time. */
function progressOf(current: NonNullable<MachineCurrentItem>, work: WorkItem | undefined, now: number) {
  if (work?.progressPercent != null) return work.progressPercent;
  if (!current.endsAt) return undefined;
  const start = new Date(current.startedAt).getTime();
  const end = new Date(current.endsAt).getTime();
  return end > start ? Math.max(0, Math.min(100, Math.round(((now - start) / (end - start)) * 100))) : undefined;
}

export function placeItem(status: WorkingGroupStatusItem): MachineItem {
  const isPlace = status.kind === 'place';
  return {
    kind: 'place',
    id: status.id,
    name: status.name,
    what: 'Place',
    art: status.icon ?? (isPlace ? placeArtOf(status.name) : artOf(status.name)),
    place: isPlace ? { icon: status.icon ?? null } : undefined,
    group: status.group,
    condition: { status: status.status, note: status.note, until: status.until },
    state: status.status === 'ok' ? 'free' : status.status,
    canChange: status.canChange,
    changedBy: status.changedBy,
  };
}

export const stateText = (item: Pick<MachineItem, 'kind' | 'state'>) =>
  item.kind === 'place' && item.state === 'free' ? 'Usable' : STATE_TEXT[item.state];

/** "1 h 20 min left", or nothing when the end is unknown or over. */
export function timeLeft(endsAt: string | null | undefined, now: number): string {
  const seconds = endsAt ? Math.round((new Date(endsAt).getTime() - now) / 1000) : 0;
  return seconds > 0 ? `${formatDuration(seconds)} left` : '';
}

/** Why a machine is in its state, or what it is doing: one line, the same in every list. */
export function reasonOf(item: MachineItem, now: number): string {
  const { state, condition, current } = item;
  if (state === 'maintenance' || state === 'out_of_order' || state === 'limited') {
    return [condition.note, backAround(condition.until)].filter(Boolean).join(', ');
  }
  if (!current) return '';
  return state === 'check' ? currentItemName(current) : timeLeft(current.endsAt, now) || currentItemName(current);
}

/** What a machine that does nothing says instead of a job. */
export const idleText = (item: MachineItem) =>
  item.lastJobAt ? `Last job ${formatRelative(item.lastJobAt)}` : 'No jobs yet';

// Tickets -------------------------------------------------------------------------

/** The open tickets about a machine or place, those that keep it from being used first. */
export function openTicketsOf(tickets: readonly WorkingGroupTicket[], id: string): WorkingGroupTicket[] {
  const rank = { out_of_order: 0, limited: 1 };
  const weight = (ticket: WorkingGroupTicket) => (ticket.useStatus ? rank[ticket.useStatus] : 2);
  return tickets
    .filter((ticket) => ticket.machineId === id || ticket.placeId === id)
    .filter((ticket) => ticket.status === 'new' || ticket.status === 'planned')
    .sort((a, b) => weight(a) - weight(b) || a.createdAt.localeCompare(b.createdAt));
}

/** What the printer or its connector needs, without what the status of the machine already says. */
export const printerNotices = (item: MachineItem) =>
  item.state === 'retired' ? [] : (item.machine?.attention ?? []).filter((notice) => notice.code !== 'out_of_order');

// Maintenance ---------------------------------------------------------------------

const DUE_ORDER = { late: 0, soon: 1, later: 2 };

/** Late first, then what comes next. */
export const byDue = (a: MaintenancePlan, b: MaintenancePlan) =>
  DUE_ORDER[a.due.state] - DUE_ORDER[b.due.state] ||
  (a.due.days ?? Number.MAX_SAFE_INTEGER) - (b.due.days ?? Number.MAX_SAFE_INTEGER) ||
  a.task.localeCompare(b.task);

const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

/** "Due today", "3 days late", "In 12 days"; without a date what is left of the hours or runs. */
export function dueText({ due }: Pick<MaintenancePlan, 'due'>): string {
  const { state, days, by, used, limit } = due;
  if (days !== undefined && !(state === 'late' && days >= 0)) {
    if (days === 0) return 'Due today';
    return days < 0 ? `${plural(-days, 'day')} late` : `In ${plural(days, 'day')}`;
  }
  if (state === 'late') return 'Due now';
  if (by !== 'days' && used !== undefined && limit !== undefined) {
    const left = Math.max(0, limit - used);
    return `In ${number.format(left)} ${by === 'runs' ? 'runs' : 'h'}`;
  }
  return state === 'soon' ? 'Due soon' : 'Later';
}

/** "Every 90 days, 200 operating hours or 50 runs". */
export function everyText(plan: Pick<MaintenancePlan, 'everyDays' | 'everyRunHours' | 'everyRuns'>): string {
  const parts = [
    plan.everyDays && plural(plan.everyDays, 'day'),
    plan.everyRunHours && plural(plan.everyRunHours, 'operating hour'),
    plan.everyRuns && plural(plan.everyRuns, 'run'),
  ].filter(Boolean) as string[];
  const last = parts.pop();
  return `Every ${parts.length ? `${parts.join(', ')} or ${last}` : last}`;
}

/** "120 of 200 h": how much of the interval that comes first is used; nothing when the caller may not see the use. */
export function usedText({ due }: Pick<MaintenancePlan, 'due'>): string {
  if (due.used === undefined || due.limit === undefined) return '';
  const unit = { days: 'days', run_hours: 'operating hours', runs: 'runs' }[due.by];
  return `${number.format(due.used)} of ${number.format(due.limit)} ${unit}`;
}

/** Plans that belong in the to-dos: late, or due within the days the plan names. */
export const isDue = (plan: MaintenancePlan) => plan.due.state !== 'later';

const hoursText = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
export const formatWholeHours = (hours: number) => `${hoursText.format(hours)} h`;

/** What an entry of the history says in one line. */
export function entryText(entry: MachineHistoryEntry): string {
  if (entry.kind === 'status' && entry.status) {
    return entry.status === 'ok'
      ? 'Can be used again'
      : STATE_TEXT[entry.status === 'limited' ? 'limited' : entry.status];
  }
  if (entry.kind === 'hours') return `Hours read off: ${formatWholeHours(entry.hours ?? 0)}`;
  return entry.text;
}
const ERROR_TEXT: Record<string, string> = {
  machine_maintenance_running: 'Another maintenance is being done on this machine. Finish or stop it first.',
  working_group_place_exists: 'The group already has a place with this name.',
  machine_retired: 'This machine is retired.',
  assignee_not_in_group: 'This person is not in the working group of the machine.',
};

/** The message of a failed change to a machine or its maintenance. */
export function machineErrorText(error: unknown): string {
  const code = apiErrorCode(error);
  return (code && ERROR_TEXT[code]) || taskErrorText(error, 'Check the fields and your connection, then try again.');
}
