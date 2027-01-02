import { LoadingSkeleton } from '../../app/LoadingSkeleton';
import { useState } from 'react';
import {
  Button,
  MenuButton,
  MenuItem,
  Select,
  SelectItem,
  TableToolbar,
  TableToolbarContent,
  TableToolbarSearch,
  TextInput,
} from '@carbon/react';
import { Add, ArrowRight, Edit, Tools, TrashCan, WarningAlt } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import type { ItemIcon } from '../../api/generated/models';
import {
  addWorkingGroupPlace,
  removeWorkingGroupPlace,
  updateWorkingGroupPlace,
} from '../../api/generated/working-groups/working-groups';
import { FilterTags } from '../../app/components/FilterTags';
import { BatchFilter, type FilterCategory, type FilterValues } from '../../app/BatchFilter';
import { DetailPanel, DetailPanelSection } from '../../app/components/DetailPanel';
import { ListWithPanel, useListPanelLayout } from '../../app/components/ListWithPanel';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { PageShell } from '../../app/PageShell';
import { useNotify } from '../../app/toasts';
import { PageSectionTabs } from '../machinelogbook/components/machineParts';
import { MachineSetupWizard } from '../machinelogbook/dialogs/MachineSetupWizard';
import { currentItemName } from '../machinelogbook/shared/status';
import { machineLogbookPaths } from '../machinelogbook/shared/paths';
import { QueryBoundary } from '../machinelogbook/shared/QueryBoundary';
import { workingGroupsOptions } from '../workinggroups/queries';
import { FilamentSummary } from './Filament';
import { IconField } from './IconField';
import { MachineArt } from './MachineArt';
import { MachineDialog, MachineStatusDialog, ReportProblemDialog } from './MachineDialogs';
import {
  machineErrorText,
  openTicketsOf,
  placeArtOf,
  printerNotices,
  reasonOf,
  STATE_TEXT,
  type MachineItem,
  type MachineState,
} from './machineModel';
import { Bar, GroupedTable, MachineNow, MachineStatus, PanelDialog, PanelTitle, TwoLines } from './MachineParts';
import { MaintenanceTable } from './Maintenance';
import { Overlay } from './Overlay';
import { machineSetupPath } from './paths';
import { slotsOptions, useMachineItems, useMachineMutation, useMachineRights, usePlans, useTickets } from './queries';
import { MachineToDo } from './ToDo';

function RemovePlaceButton({ item }: { item: MachineItem }) {
  const notify = useNotify();
  const [open, setOpen] = useState(false);
  const remove = useMachineMutation(() => removeWorkingGroupPlace(item.group!.id, item.id));
  return (
    <>
      <Button kind="danger--ghost" size="md" renderIcon={TrashCan} onClick={() => setOpen(true)}>
        Remove place
      </Button>
      {open && (
        <Overlay>
          <DestructiveActionDialog
            open
            title="Remove this place?"
            fate="permanent"
            confirmLabel="Remove place"
            pending={remove.isPending}
            error={remove.isError ? machineErrorText(remove.error) : undefined}
            onClose={() => setOpen(false)}
            onConfirm={() =>
              remove.mutate(undefined, {
                onSuccess: () => notify({ kind: 'success', title: 'Place removed', subtitle: item.name }),
              })
            }
          >
            <p>{item.name} leaves the list together with its status.</p>
          </DestructiveActionDialog>
        </Overlay>
      )}
    </>
  );
}

/** Beside the list, in the order of the machine page: status, what to do, filament. */
export function MachinePanel({ item, now }: { item: MachineItem; now: number }) {
  const navigate = useNavigate();
  const { report, manageGroups } = useMachineRights();
  const [dialog, setDialog] = useState<'status' | 'report' | 'edit' | null>(null);
  const isPrinter = item.machine?.process.integration === 'fdm_printer';
  const profile = useQuery({ ...slotsOptions(item.id), enabled: isPrinter });
  const isMachine = item.kind === 'machine';
  return (
    <DetailPanel className="mc-panel">
      <PanelTitle art={item.art} title={item.name}>
        {[item.what, item.group?.name].filter(Boolean).join(', ')}
      </PanelTitle>
      <MachineNow item={item} now={now} />
      {(isMachine || item.canChange || (item.place && manageGroups)) && (
        <div className="mc-buttons mc-buttons--two">
          {isMachine && (
            <Button
              size="md"
              renderIcon={ArrowRight}
              onClick={() => void navigate(machineLogbookPaths.machine(item.id))}
            >
              Open
            </Button>
          )}
          {item.canChange && (
            <Button size="md" kind="tertiary" onClick={() => setDialog('status')}>
              Change status
            </Button>
          )}
          {item.place && manageGroups && (
            <Button size="md" kind="tertiary" renderIcon={Edit} onClick={() => setDialog('edit')}>
              Edit
            </Button>
          )}
        </div>
      )}
      {item.state !== 'retired' && (
        <DetailPanelSection
          title="To do"
          action={
            report && (
              <Button kind="ghost" size="sm" onClick={() => setDialog('report')}>
                Report a problem
              </Button>
            )
          }
        >
          <MachineToDo item={item} />
        </DetailPanelSection>
      )}
      {profile.data && (
        <DetailPanelSection title="Filament">
          <FilamentSummary item={item} profile={profile.data} />
        </DetailPanelSection>
      )}
      {item.place && manageGroups && (
        <div>
          <RemovePlaceButton item={item} />
        </div>
      )}
      {dialog === 'status' && <MachineStatusDialog item={item} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && <PlaceDialog item={item} onClose={() => setDialog(null)} />}
      {dialog === 'report' && <ReportProblemDialog item={item} onClose={() => setDialog(null)} />}
    </DetailPanel>
  );
}

type PlaceValues = { name: string; groupId: string; icon: ItemIcon | null };

/** Adds a place, or changes one. */
function PlaceDialog({ item, onClose }: { item?: MachineItem; onClose: () => void }) {
  const notify = useNotify();
  const groups = useQuery(workingGroupsOptions).data?.items ?? [];
  const { control, handleSubmit, watch, setValue } = useForm<PlaceValues>({
    defaultValues: { name: item?.name ?? '', groupId: item?.group?.id ?? '', icon: item?.place?.icon ?? null },
  });
  const values = watch();
  const save = useMachineMutation(({ groupId, name, icon }: PlaceValues) => {
    const body = { name: name.trim(), ...(icon && { icon }) };
    return item
      ? updateWorkingGroupPlace(item.group!.id, item.id, { ...body, groupId })
      : addWorkingGroupPlace(groupId, body);
  });
  const submit = handleSubmit((values) =>
    save.mutate(values, {
      onSuccess: () => {
        notify({ kind: 'success', title: item ? 'Place saved' : 'Place added', subtitle: values.name.trim() });
        onClose();
      },
    }),
  );
  return (
    <MachineDialog
      heading={item ? 'Edit place' : 'Add a place'}
      primary={item ? 'Save' : 'Add'}
      size="md"
      pending={save.isPending}
      error={save.error}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Controller
        control={control}
        name="name"
        rules={{
          validate: (value) =>
            (value.trim() !== '' && value.trim().length <= 80) || 'Enter a name of up to 80 characters.',
        }}
        render={({ field, fieldState }) => (
          <TextInput
            id="mc-place-name"
            labelText="Name"
            helperText="A room or area without a machine."
            data-modal-primary-focus
            invalid={Boolean(fieldState.error)}
            invalidText={fieldState.error?.message}
            {...field}
          />
        )}
      />
      <Controller
        control={control}
        name="groupId"
        rules={{ required: 'Choose a working group.' }}
        render={({ field, fieldState }) => (
          <Select
            id="mc-place-group"
            labelText="Looked after by"
            invalid={Boolean(fieldState.error)}
            invalidText={fieldState.error?.message}
            helperText={
              item && values.groupId && values.groupId !== item.group?.id
                ? `Its status moves along. Problems reported so far stay with ${item.group?.name}.`
                : undefined
            }
            {...field}
          >
            <SelectItem value="" text="Choose" />
            {groups.map((group) => (
              <SelectItem key={group.id} value={group.id} text={group.name} />
            ))}
          </Select>
        )}
      />
      <IconField
        first="place"
        value={values.icon}
        suggested={placeArtOf(values.name)}
        onChange={(icon) => setValue('icon', icon)}
      />
    </MachineDialog>
  );
}

function AddButton({ onAdd }: { onAdd: (what: 'machine' | 'place') => void }) {
  const { manageMachines, manageGroups, readGroups } = useMachineRights();
  const places = manageGroups && readGroups;
  if (manageMachines && places) {
    return (
      <MenuButton label="Add" menuAlignment="bottom-end">
        <MenuItem label="Machine" onClick={() => onAdd('machine')} />
        <MenuItem label="Place" onClick={() => onAdd('place')} />
      </MenuButton>
    );
  }
  if (!manageMachines && !places) return null;
  return (
    <Button renderIcon={Add} onClick={() => onAdd(manageMachines ? 'machine' : 'place')}>
      {manageMachines ? 'Add machine' : 'Add place'}
    </Button>
  );
}

const STATES: MachineState[] = ['free', 'running', 'limited', 'maintenance', 'out_of_order', 'check', 'retired'];
const NO_GROUP = 'none';

function MachineList() {
  const { now, items, status, refetch } = useMachineItems();
  const tickets = useTickets();
  const plans = usePlans();
  const [params, setParams] = useSearchParams();
  const fits = useListPanelLayout();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterValues>({});
  const [adding, setAdding] = useState<'machine' | 'place' | null>(null);

  const problemsOf = (item: MachineItem) =>
    openTicketsOf(tickets, item.id).length + printerNotices(item).filter((n) => n.code !== 'runs_unassigned').length;
  const lateOf = (item: MachineItem) =>
    item.state === 'retired'
      ? 0
      : plans.filter((plan) => plan.machineId === item.id && plan.due.state === 'late').length;
  const passes = (key: string, ...values: string[]) =>
    !filter[key]?.length || values.some((value) => filter[key].includes(value));
  const shown = items.filter(
    (item) =>
      // Retired machines are only listed when somebody asks for them.
      (item.state !== 'retired' || filter.status?.includes('retired')) &&
      passes('status', item.state) &&
      passes('process', item.what) &&
      passes('group', item.group?.id ?? NO_GROUP) &&
      passes('todo', problemsOf(item) > 0 ? 'problem' : '', lateOf(item) > 0 ? 'late' : '') &&
      [item.name, item.what, item.group?.name, item.condition.note, item.current && currentItemName(item.current)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  // The groups keep their order and the machines theirs, whatever their status: a machine is always in the same place.
  const names = new Map(items.flatMap((item) => (item.group ? [[item.group.id, item.group.name]] : [])));
  const order = [...names].sort(([, a], [, b]) => a.localeCompare(b));
  const groups = [
    ...order.map(([id, title]) => ({ title, rows: shown.filter((item) => item.group?.id === id) })),
    {
      title: order.length ? 'Without a working group' : undefined,
      rows: shown.filter((item) => !item.group),
    },
  ];
  const first = groups.flatMap((group) => group.rows)[0];
  const selected = shown.find((item) => item.id === params.get('machine')) ?? first;
  // A place has no page of its own: without room beside the list its details open in a dialog, also from a link.
  const openPlace = fits ? undefined : items.find((item) => item.kind === 'place' && item.id === params.get('machine'));
  const select = (id: string | null) =>
    setParams(
      (previous) => {
        if (id) previous.set('machine', id);
        else previous.delete('machine');
        return previous;
      },
      { replace: true },
    );
  const open = (item: MachineItem) => {
    if (fits || item.kind === 'place') select(item.id);
    else void navigate(machineLogbookPaths.machine(item.id));
  };
  const processes = [...new Set(items.map((item) => item.what))].sort((a, b) => a.localeCompare(b));
  const categories: FilterCategory[] = [
    {
      key: 'status',
      label: 'Status',
      options: STATES.map((id) => ({ id, label: STATE_TEXT[id] })),
      helperText: 'Retired machines are only listed when selected.',
    },
    { key: 'process', label: 'Process', options: processes.map((name) => ({ id: name, label: name })) },
    {
      key: 'group',
      label: 'Working group',
      options: [...order.map(([id, label]) => ({ id, label })), { id: NO_GROUP, label: 'Without a group' }],
    },
    {
      key: 'todo',
      label: 'To do',
      options: [
        { id: 'problem', label: 'Has a problem' },
        { id: 'late', label: 'Maintenance is due' },
      ],
    },
  ];
  return (
    <QueryBoundary
      query={{ status, data: items, refetch }}
      loading={<LoadingSkeleton kind="list-panel" label="Loading" />}
      errorMessage="The machines could not be loaded."
    >
      <ListWithPanel
        panelLabel="Machine details"
        panel={
          selected ? (
            <MachinePanel key={selected.id} item={selected} now={now} />
          ) : (
            <DetailPanel>
              <p className="mc-quiet">{items.length ? 'Nothing found.' : 'No machines yet.'}</p>
            </DetailPanel>
          )
        }
      >
        <div className="mc-list list-table" data-guide="workshop-machines-table">
          <TableToolbar aria-label="Machines">
            <FilterTags categories={categories} values={filter} onChange={setFilter} />
            <TableToolbarContent className="mc-toolbar">
              <TableToolbarSearch
                persistent
                labelText="Search machines"
                placeholder="Search"
                onChange={(_, value) => setSearch(value ?? '')}
              />
              <BatchFilter
                id="machines"
                label="Machines"
                categories={categories}
                applied={filter}
                onApply={setFilter}
                onReset={() => setFilter({})}
              />
              <AddButton onAdd={setAdding} />
            </TableToolbarContent>
          </TableToolbar>
          <GroupedTable<MachineItem>
            label="Machines"
            empty={items.length ? 'Nothing found.' : 'No machines yet. Add one to start logging jobs.'}
            groups={groups}
            selected={fits ? selected?.id : undefined}
            onSelect={open}
            columns={[
              {
                header: 'Machine',
                className: 'mc-c-name',
                cell: (item) => (
                  <span className="mc-name">
                    <MachineArt art={item.art} />
                    <TwoLines sub={item.what}>
                      <button type="button" onClick={() => open(item)}>
                        {item.name}
                      </button>
                    </TwoLines>
                  </span>
                ),
              },
              { header: 'Status', className: 'mc-c-status', cell: (item) => <MachineStatus item={item} /> },
              {
                header: 'Details',
                className: 'mc-c-details',
                cell: (item) => {
                  const reason = reasonOf(item, now);
                  if (item.state !== 'running' || !item.current) {
                    return (
                      <span className="mc-clamp" title={reason}>
                        {reason}
                      </span>
                    );
                  }
                  const name = currentItemName(item.current);
                  return (
                    <span className="mc-details">
                      <span className="mc-clip" title={name}>
                        {name}
                      </span>
                      {item.progress !== undefined && <Bar percent={item.progress} label={`${name}, progress`} />}
                    </span>
                  );
                },
              },
              {
                header: 'To do',
                className: 'mc-c-flags',
                cell: (item) => {
                  const problems = problemsOf(item);
                  const late = lateOf(item);
                  return (
                    <span className="mc-flags">
                      {problems > 0 && (
                        <span title="Problems">
                          <WarningAlt aria-label="Problems" />
                          {problems}
                        </span>
                      )}
                      {late > 0 && (
                        <span title="Maintenance is due">
                          <Tools aria-label="Maintenance is due" />
                          {late}
                        </span>
                      )}
                    </span>
                  );
                },
              },
            ]}
          />
        </div>
      </ListWithPanel>
      {openPlace && (
        <PanelDialog title={openPlace.name} onClose={() => select(null)}>
          <MachinePanel item={openPlace} now={now} />
        </PanelDialog>
      )}
      {adding === 'machine' && <MachineSetupWizard open onClose={() => setAdding(null)} />}
      {adding === 'place' && <PlaceDialog onClose={() => setAdding(null)} />}
    </QueryBoundary>
  );
}

type TabKey = 'machines' | 'maintenance';
const TABS: { id: TabKey; label: string }[] = [
  { id: 'machines', label: 'Machines' },
  { id: 'maintenance', label: 'Maintenance' },
];
// Earlier links named the tabs that are settings now.
const FORMER_TABS: Record<string, string> = {
  connectors: machineLogbookPaths.connectors(),
  processes: machineSetupPath(),
  types: machineSetupPath(),
  printers: machineSetupPath('errors'),
  catalog: machineSetupPath('errors'),
  notifications: '/settings/notification-center',
};

/** Workshop › Machines: every machine and place with its status, and the maintenance of all machines. */
export function MachinesPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab') ?? '';
  if (Object.hasOwn(FORMER_TABS, requested)) return <Navigate to={FORMER_TABS[requested]} replace />;
  const tab: TabKey = requested === 'maintenance' ? 'maintenance' : 'machines';
  return (
    <PageShell
      title="Machines"
      width="wide"
      tabs={
        <PageSectionTabs
          label="Machine sections"
          guide="workshop-machines-tabs"
          selected={tab}
          sections={TABS}
          onChange={(id) => setParams(id === 'maintenance' ? { tab: id } : {}, { replace: true })}
        />
      }
    >
      {tab === 'machines' ? <MachineList /> : <MaintenanceTable />}
    </PageShell>
  );
}
