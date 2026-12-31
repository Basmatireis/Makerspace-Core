import '../../workinggroups/workinggroups.scss';
import { Add, Checkmark, Close, Edit, Undo } from '@carbon/icons-react';
import {
  Button,
  IconButton,
  OverflowMenu,
  OverflowMenuItem,
  TableToolbar,
  TableToolbarContent,
  TableToolbarSearch,
  Tag,
} from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { deleteEventTask, updateEventTask } from '../../../api/generated/events/events';
import type { Event, EventTask } from '../../../api/generated/models';
import { LoadingSkeleton } from '../../../app/LoadingSkeleton';
import { DetailPanel, DetailPanelHead, DetailPanelSection } from '../../../app/components/DetailPanel';
import { PanelFrame } from '../../../app/components/PanelFrame';
import { dateInAppTimeZone } from '../../../app/dateTime';
import { ErrorState } from '../../../app/PageState';
import { useCurrentUser } from '../../auth/auth';
import { dateParts, formatDateOnly } from '../../workinggroups/taskModel';
import { ConfirmDialog } from '../dialogs/ConfirmDialog';
import { TaskDialog } from '../dialogs/TaskDialogs';
import { eventMutationMessage } from '../errors';
import { plural } from '../format';
import { initials } from '../home/model';
import { eventTaskListsQueryOptions, eventTasksQueryOptions, invalidateEvents } from '../queries';
import { taskBody } from '../requestBodies';

type Bucket = 'overdue' | 'week' | 'later' | 'none' | 'done';
const BUCKETS: { key: Bucket; label: string }[] = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'week', label: 'This week' },
  { key: 'later', label: 'Later' },
  { key: 'none', label: 'No due date' },
  { key: 'done', label: 'Done' },
];

const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const dueOf = (task: EventTask) => (task.dueAt ? dateInAppTimeZone(task.dueAt) : null);

function bucketOf(task: EventTask, today: string): Bucket {
  if (task.status === 'done') return 'done';
  const due = dueOf(task);
  if (!due) return 'none';
  const left = days(today, due);
  return left < 0 ? 'overdue' : left < 7 ? 'week' : 'later';
}

function dueHint(task: EventTask, today: string): { text: string; tone: 'error' | 'warning' | 'plain' } | null {
  const due = dueOf(task);
  if (task.status === 'done' || !due) return null;
  const left = days(today, due);
  if (left < 0) return { text: `${plural(-left, 'day')} late`, tone: 'error' };
  if (left === 0) return { text: 'due today', tone: 'error' };
  if (left < 7) return { text: `due in ${plural(left, 'day')}`, tone: 'warning' };
  return { text: `in ${plural(left, 'day')}`, tone: 'plain' };
}

/** The event's tasks in the style of the working groups' to-dos: the list grouped by due date, the task beside it. */
export function TasksTab({ event, now, canManage }: { event: Event; now: number; canManage: boolean }) {
  const client = useQueryClient();
  const me = useCurrentUser().person;
  const today = dateInAppTimeZone(new Date(now));
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<EventTask | 'new' | null>(null);
  const [deleting, setDeleting] = useState<EventTask | null>(null);
  const listsQuery = useQuery(eventTaskListsQueryOptions(event.id));
  const tasksQuery = useQuery(eventTasksQueryOptions(event.id, { includeDone: true }));
  const lists = listsQuery.data?.items ?? [];
  const tasks = tasksQuery.data?.items ?? [];
  const change = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: async () => {
      await invalidateEvents(client);
      setDeleting(null);
    },
  });
  const failure = change.isError ? eventMutationMessage(change.error) : undefined;

  const needle = search.trim().toLowerCase();
  const visible = tasks.filter(
    (task) => !needle || `${task.title} ${task.assigneeName ?? ''}`.toLowerCase().includes(needle),
  );
  const sections = BUCKETS.map((bucket) => ({
    ...bucket,
    items: visible
      .filter((task) => bucketOf(task, today) === bucket.key)
      .sort((a, b) => (dueOf(a) ?? '9').localeCompare(dueOf(b) ?? '9') || a.title.localeCompare(b.title)),
  })).filter((section) => section.items.length > 0);
  const selected = tasks.find((task) => task.id === selectedId) ?? null;
  const update = (task: EventTask, patch: Parameters<typeof taskBody>[1]) =>
    change.mutate(() => updateEventTask(event.id, task.id, taskBody(task, patch)));

  return (
    <>
      <div className="od-split">
        <div className="od-main">
          <TableToolbar aria-label="Tasks toolbar">
            <TableToolbarContent>
              <TableToolbarSearch
                id="ev-task-search"
                labelText="Search tasks"
                placeholder="Search tasks or people"
                persistent
                value={search}
                onChange={(_change, value) => setSearch(value ?? '')}
              />
              {canManage && (
                <Button kind="primary" size="lg" renderIcon={Add} onClick={() => setEditing('new')}>
                  New task
                </Button>
              )}
            </TableToolbarContent>
          </TableToolbar>
          {failure && !deleting && <p className="ev-error">{failure}</p>}
          {(tasksQuery.isPending || listsQuery.isPending) && <LoadingSkeleton kind="table" label="Loading tasks" />}
          {tasksQuery.isError && (
            <ErrorState
              title="Unable to load tasks"
              message="Check the connection and try again."
              onRetry={() => void tasksQuery.refetch()}
            />
          )}
          {tasksQuery.isSuccess &&
            (sections.length === 0 ? (
              <p className="wg-empty">{tasks.length ? 'Nothing matches.' : 'No tasks yet.'}</p>
            ) : (
              <div className="wg-list">
                <div className="wg-lrow wg-lrow--head evl-task-row" aria-hidden="true">
                  <span>Due</span>
                  <span>What</span>
                  <span>Who</span>
                  <span />
                </div>
                {sections.map((section) => (
                  <section key={section.key} aria-labelledby={`ev-tasks-${section.key}`}>
                    <h3 id={`ev-tasks-${section.key}`} className={`wg-lweek wg-bk-${section.key}`}>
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
            ))}
        </div>
        <PanelFrame
          label="Task details"
          open={Boolean(selected)}
          onClose={() => setSelectedId(null)}
          placeholder={<p>Select a task to view details</p>}
        >
          {selected && (
            <DetailPanel className="od-detail">
              <DetailPanelHead
                title={selected.title}
                meta={dueOf(selected) ? `Due ${formatDateOnly(dueOf(selected)!)}` : 'No due date'}
                secondary={dueHint(selected, today)?.text}
                helper={lists.find((list) => list.id === selected.taskListId)?.name}
                actions={
                  <>
                    {canManage && (
                      <IconButton kind="ghost" size="sm" label="Edit task" onClick={() => setEditing(selected)}>
                        <Edit />
                      </IconButton>
                    )}
                    {canManage && (
                      <OverflowMenu flipped size="sm" iconDescription={`Actions for task ${selected.title}`}>
                        <OverflowMenuItem
                          itemText={selected.important ? 'Not important' : 'Mark important'}
                          onClick={() => update(selected, { important: !selected.important })}
                        />
                        <OverflowMenuItem itemText="Delete" isDelete hasDivider onClick={() => setDeleting(selected)} />
                      </OverflowMenu>
                    )}
                    <IconButton kind="ghost" size="sm" label="Close" onClick={() => setSelectedId(null)}>
                      <Close />
                    </IconButton>
                  </>
                }
              />
              {selected.important && (
                <div className="evl-panel-tags">
                  <Tag size="sm" type="red">
                    Important
                  </Tag>
                </div>
              )}
              {selected.description && <p className="evl-panel-text ev-pre">{selected.description}</p>}
              <DetailPanelSection title="Who">
                {selected.assigneePersonId ? (
                  <span className="wg-lwho">
                    <span className="wg-av" aria-hidden="true">
                      {initials(selected.assigneeName ?? '?')}
                    </span>
                    {selected.assigneeName ?? 'Deleted person'}
                    {selected.assigneePersonId === me.id && ' (you)'}
                  </span>
                ) : (
                  <p className="wg-muted">Nobody yet.</p>
                )}
              </DetailPanelSection>
              {canManage && (
                <div className="evl-panel-actions">
                  {!selected.assigneePersonId && selected.status !== 'done' && (
                    <Button
                      kind="secondary"
                      disabled={change.isPending}
                      onClick={() => update(selected, { assigneePersonId: me.id })}
                    >
                      I take it
                    </Button>
                  )}
                  {selected.status === 'done' ? (
                    <Button
                      kind="secondary"
                      renderIcon={Undo}
                      disabled={change.isPending}
                      onClick={() => update(selected, { status: 'open' })}
                    >
                      Open again
                    </Button>
                  ) : (
                    <Button
                      kind="primary"
                      renderIcon={Checkmark}
                      disabled={change.isPending}
                      onClick={() => update(selected, { status: 'done' })}
                    >
                      Mark done
                    </Button>
                  )}
                </div>
              )}
            </DetailPanel>
          )}
        </PanelFrame>
      </div>
      {editing && (
        <TaskDialog
          event={event}
          task={editing === 'new' ? undefined : editing}
          lists={lists}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          heading="Delete task"
          label={event.name}
          confirmText="Delete task"
          fate="permanent"
          danger
          pending={change.isPending}
          error={failure}
          onClose={() => {
            change.reset();
            setDeleting(null);
          }}
          onConfirm={() =>
            change.mutate(() => deleteEventTask(event.id, deleting.id, { expectedVersion: deleting.version }))
          }
        >
          <p>&ldquo;{deleting.title}&rdquo; is removed.</p>
        </ConfirmDialog>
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
  task: EventTask;
  bucket: Bucket;
  today: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const hint = dueHint(task, today);
  const due = dueOf(task);
  const date = due ? dateParts(due) : null;
  return (
    <button
      type="button"
      className={`wg-lrow evl-task-row wg-bk-${bucket}${selected ? ' is-selected' : ''}`}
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
        {task.important && <span className="ev-overdue"> · Important</span>}
      </span>
      <span className="wg-lwho">
        {task.assigneePersonId ? (
          <>
            <span className="wg-av" aria-hidden="true">
              {initials(task.assigneeName ?? '?')}
            </span>
            {task.assigneeName ?? 'Deleted person'}
          </>
        ) : (
          <span className="wg-muted">Unassigned</span>
        )}
      </span>
      <span className={`wg-ldue${hint ? ` is-${hint.tone}` : ''}`}>{hint?.text}</span>
    </button>
  );
}
