import { Add, Checkmark, Close, Edit, Undo } from '@carbon/icons-react';
import { Button, IconButton, TableToolbar, TableToolbarContent, TableToolbarSearch } from '@carbon/react';
import { useState } from 'react';
import { PanelFrame } from '../../../app/components/PanelFrame';
import { DetailPanel, DetailPanelHead, DetailPanelSection } from '../../../app/components/DetailPanel';
import { dateOf } from '../../opendays/model/dates';
import { Tile } from '../../workinggroups/TaskSummary';
import { dateParts, formatDateOnly } from '../../workinggroups/taskModel';
import '../../workinggroups/workinggroups.scss';
import { TaskModal } from './edit';
import { initials, ME, type ProtoEvent, type Task } from './model';
import { usePrototype } from './store';

type Bucket = 'overdue' | 'week' | 'later' | 'none' | 'done';
type Status = 'overdue' | 'week' | 'later';
type Scope = 'unassigned' | 'mine' | null;

const NO_DATE = '9999-12-31';
const BUCKETS: { key: Bucket; label: string }[] = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'week', label: 'This week' },
  { key: 'later', label: 'Later' },
  { key: 'none', label: 'No due date' },
  { key: 'done', label: 'Done' },
];
const STATUS: { key: Status; label: string }[] = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'week', label: 'Due this week' },
  { key: 'later', label: 'Later' },
];

const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function bucketOf(task: Task, today: string): Bucket {
  if (task.done) return 'done';
  if (!task.dueOn || task.dueOn === NO_DATE) return 'none';
  const left = days(today, task.dueOn);
  return left < 0 ? 'overdue' : left < 7 ? 'week' : 'later';
}
const statusOf = (task: Task, today: string): Status | null => {
  const bucket = bucketOf(task, today);
  return bucket === 'done' ? null : bucket === 'none' ? 'later' : bucket;
};
function dueHint(task: Task, today: string): { text: string; tone: 'error' | 'warning' | 'plain' } | null {
  if (task.done || !task.dueOn || task.dueOn === NO_DATE) return null;
  const left = days(today, task.dueOn);
  if (left < 0) return { text: `${plural(-left, 'day')} late`, tone: 'error' };
  if (left === 0) return { text: 'due today', tone: 'error' };
  if (left < 7) return { text: `due in ${plural(left, 'day')}`, tone: 'warning' };
  return { text: `in ${plural(left, 'day')}`, tone: 'plain' };
}

/**
 * PROTOTYPE: the event's tasks in the style of the working groups' tickets & to-dos: a status bar and two tiles that
 * filter, the list grouped by due date, and the task beside it.
 */
export function TasksTab({ event }: { event: ProtoEvent }) {
  const { updateEvent } = usePrototype();
  const today = dateOf(new Date());
  const [status, setStatus] = useState<Status | null>(null);
  const [scope, setScope] = useState<Scope>(null);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Task | 'new' | null>(null);

  const tasks = event.tasks;
  const open = tasks.filter((task) => !task.done);
  const mine = (task: Task) => task.assignee === ME.name;
  const counts: Record<Status, number> = { overdue: 0, week: 0, later: 0 };
  for (const task of open) counts[statusOf(task, today) ?? 'later'] += 1;
  const unassigned = open.filter((task) => !task.assignee);
  const own = open.filter(mine);

  const needle = search.trim().toLowerCase();
  const visible = tasks.filter((task) => {
    if (needle && !`${task.title} ${task.assignee ?? ''}`.toLowerCase().includes(needle)) return false;
    if (status || scope) {
      if (task.done) return false;
      if (status && statusOf(task, today) !== status) return false;
      if (scope === 'unassigned' && task.assignee) return false;
      if (scope === 'mine' && !mine(task)) return false;
    }
    return true;
  });
  const sections = BUCKETS.map((bucket) => ({
    ...bucket,
    items: visible
      .filter((task) => bucketOf(task, today) === bucket.key)
      .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.title.localeCompare(b.title)),
  })).filter((section) => section.items.length > 0);
  const selected = tasks.find((task) => task.id === selectedId) ?? null;

  const setDone = (task: Task, done: boolean) =>
    updateEvent(event.id, (current) => ({
      ...current,
      tasks: current.tasks.map((item) => (item.id === task.id ? { ...item, done } : item)),
    }));

  return (
    <>
      <div className="wg-summary">
        <section className="wg-sbar" aria-label="Open tasks">
          <div className="wg-sbar__head">
            <div className="wg-sbar__sum">
              <span className="wg-sbar__n">{open.length}</span>
              <span className="wg-sbar__l">
                open
                <small>tasks</small>
              </span>
            </div>
            <span className="wg-sbar__facts">
              {plural(tasks.length - open.length, 'task')} done · {unassigned.length} without anyone
            </span>
          </div>
          <div className="wg-sbar__bar" aria-hidden="true">
            {STATUS.filter((column) => counts[column.key] > 0).map((column) => (
              <span
                key={column.key}
                className={`wg-sbar__seg wg-st-${column.key}`}
                style={{ flexGrow: counts[column.key] }}
              />
            ))}
          </div>
          <div className="wg-sbar__cols wg-sbar__cols--3">
            {STATUS.map((column) => (
              <button
                key={column.key}
                type="button"
                className={`wg-sbar__col wg-st-${column.key}`}
                aria-pressed={status === column.key}
                onClick={() => setStatus(status === column.key ? null : column.key)}
              >
                <span className="wg-sbar__cn">{counts[column.key]}</span>
                <span className="wg-sbar__cl">{column.label}</span>
              </button>
            ))}
          </div>
        </section>
        <Tile
          title="Unassigned"
          count={unassigned.length}
          pressed={scope === 'unassigned'}
          onClick={() => setScope(scope === 'unassigned' ? null : 'unassigned')}
          rows={[
            ['Overdue', String(unassigned.filter((task) => statusOf(task, today) === 'overdue').length)],
            ['Due this week', String(unassigned.filter((task) => statusOf(task, today) === 'week').length)],
          ]}
        />
        <Tile
          title="Mine"
          count={own.length}
          pressed={scope === 'mine'}
          onClick={() => setScope(scope === 'mine' ? null : 'mine')}
          rows={[
            ['Overdue', String(own.filter((task) => statusOf(task, today) === 'overdue').length)],
            ['Due this week', String(own.filter((task) => statusOf(task, today) === 'week').length)],
          ]}
        />
      </div>

      <div className="od-split">
        <div className="od-main">
          <TableToolbar aria-label="Tasks toolbar">
            <TableToolbarContent>
              <TableToolbarSearch
                id="evp-task-search"
                labelText="Search tasks"
                placeholder="Search tasks or people"
                persistent
                value={search}
                onChange={(_change, value) => setSearch(value ?? '')}
              />
              <Button kind="primary" size="lg" renderIcon={Add} onClick={() => setEditing('new')}>
                New task
              </Button>
            </TableToolbarContent>
          </TableToolbar>
          {sections.length === 0 ? (
            <p className="wg-empty">{tasks.length ? 'Nothing matches.' : 'No tasks yet.'}</p>
          ) : (
            <div className="wg-list">
              <div className="wg-lrow wg-lrow--head evp-task-row" aria-hidden="true">
                <span>Due</span>
                <span>What</span>
                <span>Who</span>
                <span />
              </div>
              {sections.map((section) => (
                <section key={section.key} aria-labelledby={`evp-tasks-${section.key}`}>
                  <h3 id={`evp-tasks-${section.key}`} className={`wg-lweek wg-bk-${section.key}`}>
                    {section.label} <small>{section.items.length}</small>
                  </h3>
                  <ul className="wg-llist">
                    {section.items.map((task) => (
                      <li key={task.id}>
                        <TaskRow
                          task={task}
                          bucket={section.key}
                          today={today}
                          selected={task.id === selectedId}
                          onSelect={() => setSelectedId(task.id)}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
        <PanelFrame
          label="Task details"
          open={Boolean(selected)}
          onClose={() => setSelectedId(null)}
          placeholder={<p>Pick a task to see it here, mark it done or hand it to someone.</p>}
        >
          {selected && (
            <DetailPanel className="od-detail">
              <DetailPanelHead
                title={selected.title}
                meta={
                  selected.dueOn && selected.dueOn !== NO_DATE ? `Due ${formatDateOnly(selected.dueOn)}` : 'No due date'
                }
                secondary={dueHint(selected, today)?.text}
                actions={
                  <>
                    <IconButton kind="ghost" size="sm" label="Edit task" onClick={() => setEditing(selected)}>
                      <Edit />
                    </IconButton>
                    <IconButton kind="ghost" size="sm" label="Close" onClick={() => setSelectedId(null)}>
                      <Close />
                    </IconButton>
                  </>
                }
              />
              <DetailPanelSection title="Who">
                {selected.assignee ? (
                  <span className="wg-lwho">
                    <span className="wg-av" aria-hidden="true">
                      {initials(selected.assignee)}
                    </span>
                    {selected.assignee === ME.name ? `${selected.assignee} (you)` : selected.assignee}
                  </span>
                ) : (
                  <p className="wg-muted">Nobody yet.</p>
                )}
              </DetailPanelSection>
              <div className="evp-panel-actions">
                {!selected.assignee && !selected.done && (
                  <Button
                    kind="secondary"
                    onClick={() =>
                      updateEvent(event.id, (current) => ({
                        ...current,
                        tasks: current.tasks.map((item) =>
                          item.id === selected.id ? { ...item, assignee: ME.name } : item,
                        ),
                      }))
                    }
                  >
                    I take it
                  </Button>
                )}
                {selected.done ? (
                  <Button kind="secondary" renderIcon={Undo} onClick={() => setDone(selected, false)}>
                    Open again
                  </Button>
                ) : (
                  <Button kind="primary" renderIcon={Checkmark} onClick={() => setDone(selected, true)}>
                    Mark done
                  </Button>
                )}
              </div>
            </DetailPanel>
          )}
        </PanelFrame>
      </div>
      {editing && (
        <TaskModal event={event} task={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

function TaskRow({
  task,
  bucket,
  today,
  selected,
  onSelect,
}: {
  task: Task;
  bucket: Bucket;
  today: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const hint = dueHint(task, today);
  const date = task.dueOn && task.dueOn !== NO_DATE ? dateParts(task.dueOn) : null;
  return (
    <button
      type="button"
      className={`wg-lrow evp-task-row wg-bk-${bucket}${selected ? ' is-selected' : ''}`}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <span className="wg-ldate">
        {date ? (
          <>
            <span className="wg-ldate__wd">{date.weekday}</span>
            <span className="wg-ldate__d">{date.day}</span>
            <span className="wg-ldate__m">{date.month}</span>
          </>
        ) : (
          <span className="wg-ldate__none">–</span>
        )}
      </span>
      <span className="wg-lwhat">
        <span className="wg-lwhat__title">{task.title}</span>
      </span>
      <span className="wg-lwho">
        {task.assignee ? (
          <>
            <span className="wg-av" aria-hidden="true">
              {initials(task.assignee)}
            </span>
            {task.assignee}
          </>
        ) : (
          <span className="wg-muted">Unassigned</span>
        )}
      </span>
      <span className={`wg-ldue${hint ? ` is-${hint.tone}` : ''}`}>{hint?.text}</span>
    </button>
  );
}
