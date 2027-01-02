import { dayKeyOf, wallTime } from '../dates';
import { isPrinting, type RenderAnnouncement, type RenderData, type RenderMachine, type RenderTodo } from '../types';
import { WORDS } from '../poster/posterText';

// What the workshop screen shows right now. It is for the people working in the makerspace and always in English.

const DAY_MS = 86_400_000;
/** Several notices take turns. */
const NOTICE_MS = 12_000;

export type MachineFigures = {
  /** The big word or number beside the name; null without one. */
  figure: string | null;
  /** The line below it, for a machine that does not print. */
  line: string;
  printing: boolean;
};

export function machineFigures(machine: RenderMachine, liveAvailable: boolean): MachineFigures {
  const printing = liveAvailable && isPrinting(machine);
  if (printing) {
    const figure = machine.progressPercent === null ? null : `${machine.progressPercent}%`;
    const line = { preparing: 'Getting ready.', paused: 'Paused.' }[machine.state as string] ?? 'Printing.';
    return { figure, line, printing };
  }
  if (machine.outOfService) return { figure: null, line: 'Out of service.', printing };
  if (!liveAvailable || machine.stale || machine.state === 'unknown')
    return { figure: null, line: 'Status unknown.', printing };
  return { figure: 'Free', line: machine.state === 'failed' ? 'The last print failed.' : 'Ready to print.', printing };
}

/** The notice whose turn it is. One over the full screen covers everything and is not repeated here. */
export function noticeOf(announcements: readonly RenderAnnouncement[], now: number): RenderAnnouncement | null {
  const items = announcements.filter((item) => item.showAs !== 'full');
  return items.length === 0 ? null : items[Math.floor(now / NOTICE_MS) % items.length];
}

export const TODO_ROWS = 7;

/** The rows that fit, what is left over and the number of open to-dos. */
export function todoRows(todos: readonly RenderTodo[]) {
  const rows = todos.slice(0, todos.length > TODO_ROWS ? TODO_ROWS - 1 : TODO_ROWS);
  const openIn = (items: readonly RenderTodo[]) => items.filter((todo) => !todo.doneAt).length;
  const open = openIn(todos);
  return { rows, open, more: open - openIn(rows) };
}

export type Due = { text: string; tone: 'late' | 'today' | 'later' };

export function dueOf(dueOn: string | undefined, now: number, timeZone: string | undefined): Due | null {
  if (!dueOn) return null;
  const due = new Date(`${dueOn}T00:00:00Z`);
  const days = Math.round((due.getTime() - Date.parse(`${dayKeyOf(wallTime(now, timeZone))}T00:00:00Z`)) / DAY_MS);
  if (days < 0) return { text: days === -1 ? '1 day late' : `${-days} days late`, tone: 'late' };
  if (days === 0) return { text: 'today', tone: 'today' };
  if (days === 1) return { text: 'by tomorrow', tone: 'later' };
  const { weekdays, shortMonths } = WORDS.en;
  return {
    text: `by ${weekdays[due.getUTCDay()]} ${due.getUTCDate()} ${shortMonths[due.getUTCMonth()]}`,
    tone: 'later',
  };
}

/** The configured printers the display knows, from left to right; one hidden from signage is not there. */
export const shownPrinters = <T extends { machineId: string }>(printers: readonly T[], data: RenderData) =>
  printers.flatMap((printer) => {
    const machine = data.machines.find((item) => item.machineId === printer.machineId);
    return machine ? [{ printer, machine }] : [];
  });
