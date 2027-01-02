import { useState } from 'react';
import { Button, Link as CarbonLink, TableToolbar, TableToolbarContent, TableToolbarSearch } from '@carbon/react';
import { Add, TrashCan } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { MachineHistoryEntry, MachineHistoryKind, MaintenancePlan } from '../../api/generated/models';
import { removeMachineHistoryEntry } from '../../api/generated/machines/machines';
import { useUrlFilters } from '../../app/useUrlFilters';
import { BatchFilter, type FilterCategory } from '../../app/BatchFilter';
import { FilterTags } from '../../app/components/FilterTags';
import { DetailPanel, DetailPanelSection } from '../../app/components/DetailPanel';
import { StackCard } from '../../app/components/CardList';
import { ListWithPanel, useListPanelLayout } from '../../app/components/ListWithPanel';
import { formatDate, formatDateTime } from '../../app/dateTime';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { useNotify } from '../../app/toasts';
import { useCurrentUser } from '../auth/auth';
import { machineLogbookPaths } from '../machinelogbook/shared/paths';
import { QueryBoundary } from '../machinelogbook/shared/QueryBoundary';
import { STATUS_WINDOW_DAYS } from '../workinggroups/statusModel';
import { plural } from '../workinggroups/taskModel';
import { RepairDialog } from './MachineDialogs';
import {
  artOf,
  byDue,
  entryText,
  everyText,
  formatWholeHours,
  machineErrorText,
  usedText,
  type MachineItem,
} from './machineModel';
import { Bar, DueStatus, GroupedTable, PanelDialog, PanelTitle, TwoLines } from './MachineParts';
import { DoMaintenanceDialog, PlanDialog } from './MaintenanceDialogs';
import { Overlay } from './Overlay';
import { machineHistoryOptions, maintenancePlansOptions, useMachineMutation, useMachineRights } from './queries';

const machineLink = (plan: MaintenancePlan) => (
  <CarbonLink as={Link} to={machineLogbookPaths.machine(plan.machineId)}>
    {plan.machineName}
  </CarbonLink>
);

/** One plan: what to do, with what, and who did it last. */
export function PlanPanel({
  plan,
  item,
  onDo,
  onEdit,
}: {
  plan: MaintenancePlan;
  item?: MachineItem;
  onDo: () => void;
  onEdit: () => void;
}) {
  const { due } = plan;
  const used = usedText(plan);
  const intervals = [plan.everyDays, plan.everyRunHours, plan.everyRuns].filter(Boolean).length;
  return (
    <DetailPanel className="mc-panel">
      <PanelTitle art={item?.art ?? artOf(plan.machineName)} title={plan.task}>
        {item ? plan.machineName : machineLink(plan)}
      </PanelTitle>
      <div className="mc-now">
        <h3>
          <DueStatus plan={plan} />
        </h3>
        {due.used !== undefined && due.limit !== undefined && (
          <Bar
            percent={(due.used / due.limit) * 100}
            tone={due.state === 'later' ? undefined : due.state}
            label={`${plan.task}, ${used}`}
          />
        )}
        <p className="mc-help">
          {used && `${used}. `}
          {everyText(plan)}
          {intervals > 1 && ', whichever comes first'}.
        </p>
      </div>
      {plan.canChange && (
        <div className="mc-buttons mc-buttons--two">
          <Button size="md" onClick={onDo}>
            {plan.working ? 'Continue' : 'Start'}
          </Button>
          <Button size="md" kind="tertiary" onClick={onEdit}>
            Edit plan
          </Button>
        </div>
      )}
      <DetailPanelSection>
        <dl className="mc-facts">
          <dt>Who</dt>
          <dd>{plan.assignee?.displayName ?? 'Whoever has time'}</dd>
          {plan.minutes !== undefined && (
            <>
              <dt>Takes</dt>
              <dd>About {plan.minutes} min</dd>
            </>
          )}
          {plan.part && (
            <>
              <dt>Needs</dt>
              <dd>{plan.part}</dd>
            </>
          )}
          <dt>Meanwhile</dt>
          <dd>{plan.blocksUse ? 'Machine is out of use' : 'Machine can be used'}</dd>
        </dl>
      </DetailPanelSection>
      {plan.steps.length > 0 && (
        <DetailPanelSection title="Steps">
          <ol className="mc-steps">
            {plan.steps.map((step, index) => (
              <li key={`${index}-${step}`}>{step}</li>
            ))}
          </ol>
        </DetailPanelSection>
      )}
      <DetailPanelSection title="Done before">
        {plan.records.length ? (
          <ul className="mc-before">
            {plan.records.map((record) => (
              <li key={record.id}>
                <TwoLines sub={record.note}>{formatDate(record.at)}</TwoLines>
                <span>
                  {record.kind === 'note'
                    ? `Note by ${record.person?.displayName ?? 'somebody'}`
                    : record.person?.displayName}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mc-quiet">Not recorded yet.</p>
        )}
      </DetailPanelSection>
    </DetailPanel>
  );
}

const KIND_TEXT: Record<MachineHistoryKind, string> = {
  status: 'Status',
  problem: 'Problem',
  maintenance: 'Maintenance',
  repair: 'Repair',
  note: 'Note',
  hours: 'Hours',
  printer: 'Printer',
};

const entryNote = (entry: MachineHistoryEntry) =>
  [entry.kind === 'status' ? entry.text : '', entry.note].filter(Boolean).join(', ');

/** For a text that should not be there, for example the name of somebody. */
function RemoveEntryButton({ entry, item }: { entry: MachineHistoryEntry; item: MachineItem }) {
  const notify = useNotify();
  const [open, setOpen] = useState(false);
  const remove = useMachineMutation(() => removeMachineHistoryEntry(item.id, entry.id));
  const isStatus = entry.kind === 'status';
  const label = isStatus ? 'Remove note' : 'Remove entry';
  return (
    <div>
      <Button kind="danger--ghost" size="md" renderIcon={TrashCan} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <Overlay>
          <DestructiveActionDialog
            open
            title={isStatus ? 'Remove this note?' : 'Remove this entry?'}
            fate="permanent"
            confirmLabel={label}
            pending={remove.isPending}
            error={remove.isError ? machineErrorText(remove.error) : undefined}
            onClose={() => setOpen(false)}
            onConfirm={() =>
              remove.mutate(undefined, {
                onSuccess: () => {
                  setOpen(false);
                  notify({ kind: 'success', title: isStatus ? 'Note removed' : 'Entry removed', subtitle: item.name });
                },
              })
            }
          >
            <p>
              {isStatus
                ? 'The status change stays in the history, without its note.'
                : `“${entryText(entry)}” leaves the history of ${item.name}.`}
            </p>
          </DestructiveActionDialog>
        </Overlay>
      )}
    </div>
  );
}

function EntryPanel({ entry, item }: { entry: MachineHistoryEntry; item: MachineItem }) {
  const { manageMachines, manageGroups } = useMachineRights();
  const removable = ['maintenance', 'repair', 'note'].includes(entry.kind) || (entry.kind === 'status' && entry.text);
  const note = entryNote(entry);
  return (
    <DetailPanel className="mc-panel">
      <PanelTitle art={item.art} title={entryText(entry)}>
        {item.name}
      </PanelTitle>
      <dl className="mc-facts">
        <dt>What</dt>
        <dd>{KIND_TEXT[entry.kind]}</dd>
        <dt>When</dt>
        <dd>{formatDateTime(entry.at)}</dd>
        {(entry.person || entry.kind === 'printer') && (
          <>
            <dt>Who</dt>
            <dd>{entry.person?.displayName ?? 'Reported by the printer'}</dd>
          </>
        )}
        {entry.hours !== undefined && entry.kind !== 'hours' && (
          <>
            <dt>At</dt>
            <dd>{formatWholeHours(entry.hours)}</dd>
          </>
        )}
        {note && (
          <>
            <dt>Note</dt>
            <dd>{note}</dd>
          </>
        )}
      </dl>
      {(manageMachines || manageGroups) && removable && <RemoveEntryButton entry={entry} item={item} />}
    </DetailPanel>
  );
}

const DAY_MS = 86_400_000;

/** On which of the last 90 days the machine could not be used, or only with limits. */
export function Availability({ machineId }: { machineId: string }) {
  const history = useQuery(machineHistoryOptions(machineId));
  if (!history.data) return null;
  const start = new Date(history.data.windowStart).getTime();
  // The window ends now, that is when the history was read.
  const end = Math.max(start + DAY_MS, history.dataUpdatedAt);
  const parts = history.data.periods
    .filter((period) => period.status !== 'ok')
    .map((period) => ({
      status: period.status,
      from: Math.max(start, new Date(period.from).getTime()),
      to: Math.min(end, new Date(period.to).getTime()),
    }))
    .filter((part) => part.to > part.from);
  const days = (limited: boolean) =>
    Math.ceil(
      parts
        .filter((part) => (part.status === 'limited') === limited)
        .reduce((sum, part) => sum + part.to - part.from, 0) / DAY_MS,
    );
  const lost = days(false);
  const limited = days(true);
  const text =
    [lost > 0 && `${plural(lost, 'day')} out of use`, limited > 0 && `${plural(limited, 'day')} with limits`]
      .filter(Boolean)
      .join(', ') || 'Usable every day';
  const share = (ms: number) => `${(ms / (end - start)) * 100}%`;
  return (
    <StackCard title={`Last ${STATUS_WINDOW_DAYS} days`}>
      <div className="mc-days" role="img" aria-label={text}>
        {parts.map((part) => (
          <i
            key={part.from}
            className={part.status === 'limited' ? 'mc-days__limited' : undefined}
            style={{ insetInlineStart: share(part.from - start), inlineSize: share(part.to - part.from) }}
          />
        ))}
      </div>
      <div className="mc-between mc-quiet">
        <span>{formatDate(history.data.windowStart)}</span>
        <span>{text}</span>
        <span>Today</span>
      </div>
    </StackCard>
  );
}

type Row = { id: string; plan?: MaintenancePlan; entry?: MachineHistoryEntry };
const DUE_GROUPS = [
  ['late', 'Due'],
  ['soon', 'Soon'],
  ['later', 'Later'],
] as const;
/** What the table of one machine can be narrowed to; the history entries of each choice. */
const SHOW_KINDS: { id: string; label: string; kinds: MachineHistoryKind[] }[] = [
  { id: 'plan', label: 'Planned', kinds: [] },
  { id: 'done', label: 'Done', kinds: ['maintenance', 'repair'] },
  { id: 'problem', label: 'Problems', kinds: ['problem'] },
  { id: 'other', label: 'Other', kinds: ['status', 'hours', 'note', 'printer'] },
];
const showIdOf = (kind: MachineHistoryKind) => SHOW_KINDS.find((item) => item.kinds.includes(kind))?.id ?? 'other';
const ANYBODY = 'anybody';
const NO_GROUP = 'none';
const FILTER_KEYS = ['show', 'machine', 'due', 'who', 'group'];

/**
 * The maintenance plans by when they are due, the selected one always beside them; of all machines or of one. The
 * table of one machine goes on below the plans with everything that has happened to it.
 */
export function MaintenanceTable({ item }: { item?: MachineItem }) {
  const me = useCurrentUser().person.id;
  const { manageMachines, manageGroups } = useMachineRights();
  const query = useQuery(maintenancePlansOptions(item?.id));
  const history = useQuery({ ...machineHistoryOptions(item?.id ?? ''), enabled: Boolean(item) });
  const fits = useListPanelLayout();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useUrlFilters(FILTER_KEYS);
  const [picked, setPicked] = useState('');
  const [doing, setDoing] = useState<MaintenancePlan | null>(null);
  const [editing, setEditing] = useState<{ plan?: MaintenancePlan } | null>(null);
  const [logging, setLogging] = useState(false);

  const all = query.data?.items ?? [];
  const passes = (key: string, value: string) => !filter[key]?.length || filter[key].includes(value);
  const matches = (...text: (string | undefined)[]) =>
    text.filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase());
  const plans = all
    .filter((plan) => passes('show', 'plan') && passes('machine', plan.machineId) && passes('due', plan.due.state))
    .filter(
      (plan) => passes('who', plan.assignee?.personId ?? ANYBODY) && passes('group', plan.workingGroup?.id ?? NO_GROUP),
    )
    .filter((plan) => matches(plan.task, plan.machineName, plan.assignee?.displayName))
    .sort(byDue);
  const entries = (history.data?.items ?? []).filter(
    (entry) =>
      passes('show', showIdOf(entry.kind)) &&
      matches(
        entryText(entry),
        entryNote(entry),
        KIND_TEXT[entry.kind],
        formatDate(entry.at),
        entry.person?.displayName,
      ),
  );
  const groups: { title: string; rows: Row[] }[] = [
    ...DUE_GROUPS.map(([state, title]) => ({
      title,
      rows: plans.filter((plan) => plan.due.state === state).map((plan) => ({ id: plan.id, plan })),
    })),
    { title: 'History', rows: entries.map((entry) => ({ id: entry.id, entry })) },
  ];
  const rows = groups.flatMap((group) => group.rows);
  const selected = rows.find((row) => row.id === picked) ?? rows[0];
  const filtered = Boolean(search.trim()) || Object.values(filter).some((values) => values.length > 0);
  const mayPlan = item ? item.canChange : manageMachines || manageGroups || all.some((plan) => plan.canChange);

  const people = new Map(
    all.flatMap((plan) => (plan.assignee ? [[plan.assignee.personId, plan.assignee.displayName]] : [])),
  );
  people.delete(me);
  const workingGroups = new Map(
    all.flatMap((plan) => (plan.workingGroup ? [[plan.workingGroup.id, plan.workingGroup.name]] : [])),
  );
  const machines = new Map(all.map((plan) => [plan.machineId, plan.machineName]));
  const options = (from: Map<string, string>) =>
    [...from].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
  const categories: FilterCategory[] = item
    ? [{ key: 'show', label: 'Show', options: SHOW_KINDS.map(({ id, label }) => ({ id, label })) }]
    : [
        { key: 'machine', label: 'Machine', options: options(machines) },
        { key: 'due', label: 'Due', options: DUE_GROUPS.map(([id, label]) => ({ id, label })) },
        {
          key: 'who',
          label: 'Who',
          options: [{ id: me, label: 'You' }, { id: ANYBODY, label: 'Whoever has time' }, ...options(people)],
        },
        {
          key: 'group',
          label: 'Working group',
          options: [...options(workingGroups), { id: NO_GROUP, label: 'Without a group' }],
        },
      ];

  const panel = selected?.plan ? (
    <PlanPanel
      plan={selected.plan}
      item={item}
      onDo={() => setDoing(selected.plan!)}
      onEdit={() => setEditing({ plan: selected.plan })}
    />
  ) : selected?.entry && item ? (
    <EntryPanel entry={selected.entry} item={item} />
  ) : (
    <DetailPanel>
      <p className="mc-quiet">{filtered ? 'Nothing found.' : 'Nothing planned yet.'}</p>
    </DetailPanel>
  );
  const boundary = {
    status:
      query.isError || (item && history.isError)
        ? ('error' as const)
        : query.isPending || (item && history.isPending)
          ? ('pending' as const)
          : ('success' as const),
    data: query.data,
    refetch: () => {
      void history.refetch();
      return query.refetch();
    },
  };
  return (
    <QueryBoundary query={boundary} errorMessage="The maintenance could not be loaded.">
      <ListWithPanel panelLabel="Maintenance details" panel={panel}>
        <div className="mc-list list-table">
          <TableToolbar aria-label="Maintenance">
            <FilterTags categories={categories} values={filter} onChange={setFilter} />
            <TableToolbarContent className="mc-toolbar">
              <TableToolbarSearch
                persistent
                labelText="Search maintenance"
                placeholder="Search"
                onChange={(_, value) => setSearch(value ?? '')}
              />
              <BatchFilter
                id="maintenance"
                label="Maintenance"
                categories={categories}
                applied={filter}
                onApply={setFilter}
                onReset={() => setFilter({})}
              />
              {item && mayPlan && (
                <Button kind="ghost" onClick={() => setLogging(true)}>
                  Log a repair
                </Button>
              )}
              {mayPlan && (
                <Button renderIcon={Add} onClick={() => setEditing({})}>
                  New plan
                </Button>
              )}
            </TableToolbarContent>
          </TableToolbar>
          <GroupedTable<Row>
            label="Maintenance"
            empty={
              filtered
                ? 'Nothing found.'
                : item
                  ? 'No maintenance planned, and nothing has happened yet.'
                  : 'No maintenance planned yet.'
            }
            selected={fits ? selected?.id : undefined}
            onSelect={(row) => setPicked(row.id)}
            groups={groups}
            columns={[
              {
                header: item ? 'What' : 'Task',
                className: 'mc-c-task',
                cell: ({ id, plan, entry }) => (
                  <TwoLines sub={entry ? KIND_TEXT[entry.kind] : item ? everyText(plan!) : plan!.machineName}>
                    <button type="button" className={entry && 'mc-past'} onClick={() => setPicked(id)}>
                      {plan ? plan.task : entryText(entry!)}
                    </button>
                  </TwoLines>
                ),
              },
              {
                header: item ? 'When' : 'Due',
                className: 'mc-c-status',
                cell: ({ plan, entry }) => (plan ? <DueStatus plan={plan} /> : formatDate(entry!.at)),
              },
              {
                header: 'Who',
                className: 'mc-c-details mc-c-who',
                cell: ({ plan, entry }) => {
                  if (entry) return entry.person?.displayName;
                  if (plan!.working?.person) return `${plan!.working.person.displayName} is on it`;
                  return plan!.assignee?.displayName ?? <span className="mc-quiet">Whoever has time</span>;
                },
              },
            ]}
          />
        </div>
      </ListWithPanel>
      {!fits && selected?.id === picked && !doing && !editing && (
        <PanelDialog
          title={selected.plan ? selected.plan.task : entryText(selected.entry!)}
          onClose={() => setPicked('')}
        >
          {panel}
        </PanelDialog>
      )}
      {doing && <DoMaintenanceDialog plan={doing} onClose={() => setDoing(null)} />}
      {editing && <PlanDialog plan={editing.plan} machineId={item?.id} onClose={() => setEditing(null)} />}
      {logging && item && <RepairDialog item={item} onClose={() => setLogging(false)} />}
    </QueryBoundary>
  );
}
