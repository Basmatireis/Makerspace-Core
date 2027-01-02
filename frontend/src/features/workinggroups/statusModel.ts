import { dateParts, isMakerspaceTodo, MAKERSPACE, type Task } from './taskModel';

export const STATUS_WINDOW_DAYS = 90;

/** "back around 3 Dec" for a plain `YYYY-MM-DD` date. */
export function backAround(until: string | undefined): string | null {
  if (!until) return null;
  const parts = dateParts(until.slice(0, 10));
  return `back around ${parts.day} ${parts.month}`;
}

/** The tasks page with one entry selected. */
export const taskLink = (task: Task) =>
  `/working-groups/tasks?group=${isMakerspaceTodo(task) ? MAKERSPACE : (task.groupId ?? 'all')}&item=${encodeURIComponent(task.key)}`;
