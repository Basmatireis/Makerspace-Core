import { TableRowsSkeleton } from '../../../app/LoadingSkeleton';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  Button,
  DataTable,
  IconButton,
  Link as CarbonLink,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableToolbar,
  TableToolbarContent,
  TableToolbarSearch,
} from '@carbon/react';
import { ListPagination } from '../../../app/components/ListPagination';
import { StickyHeadTable } from '../../../app/components/StickyHeadTable';
import { Add, Filter } from '@carbon/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type {
  BillingParty,
  JobBillingState,
  ListMachineLogbookWorkItemsParams,
  ListMachineLogbookWorkItemsSort,
  Operator,
  WorkItem,
} from '../../../api/generated/models';
import { AttentionFlag, attentionColumnClassName } from '../../../app/components/AttentionFlag';
import { FuzzySelectField } from '../../../app/components/FuzzyComboBox';
import { useListPanelLayout } from '../../../app/components/ListWithPanel';
import { PERIOD_KEYS, PeriodField, periodOf } from '../../../app/components/periodCategory';
import { readList, writeList } from '../../../app/listParam';
import { periodInstants } from '../../../app/period';
import { formatDate, formatTime } from '../../../app/dateTime';
import { EmptyState } from '../../../app/PageState';
import { useCurrentUser } from '../../auth/auth';
import { canLookupJobParties } from '../../auth/permissions';
import { PersonPicker } from '../../users/PersonPicker';
import { JobFormModal } from '../dialogs/JobFormModal';
import {
  billingPartySource,
  machinesQuery,
  materialQuery,
  operatorSource,
  pricingQuery,
  processesQuery,
  workItemsQuery,
} from '../queries';
import { materialTypesQuery } from '../inventoryQueries';
import { useServerTableState } from '../shared/DirectoryTable';
import { machineLogbookPaths } from '../shared/paths';
import { workItemName } from '../shared/status';
import { useCan } from '../shared/useCan';
import {
  billingFilterOptions,
  BillingText,
  jobPhase,
  outcomeFilterOptions,
  spanText,
  statusesFor,
  statusFilterOptions,
} from './jobStatus';
import { UnassignedRunsStrip } from './UnassignedRunsStrip';
import '../styles/jobs.scss';
import './jobs.scss';

/** The item shown in the detail panel next to the table: a job or an unassigned run. */
export type JobsSelection = { kind: 'job' | 'run'; id: string };

export interface JobsTableProps {
  /** Shows the Machine column and the machine and process filters (default). Off on a machine's own page. */
  machineColumn?: boolean;
  /** Lists only the jobs and unassigned runs of this machine; New job starts with it. */
  machineId?: string;
  /** Only items with attention flags (the "Needs attention" section). */
  attention?: boolean;
  /** Prefix of the URL parameters (search, filters, page, sort), so several tables can share a page. */
  urlPrefix?: string;
  /** The selected row, highlighted. */
  selected?: JobsSelection | null;
  /** Row click while the detail panel fits (≥ 1056 px); below that a row click opens the job or run page. */
  onSelect?: (selection: JobsSelection) => void;
}

const SORT_KEYS: Record<string, ListMachineLogbookWorkItemsSort> = {
  job: 'name',
  machine: 'machine',
  recipient: 'customer',
  started: 'startedAt',
};
const columnClassName = (key: string) => {
  if (key === 'attention') return attentionColumnClassName;
  if (key === 'job') return 'list-main';
  return ['machine', 'recipient', 'billing'].includes(key) ? 'mj-hide-narrow list-side' : undefined;
};
const NO_JOBS: WorkItem[] = [];
const WORK_REFRESH_MS = 10_000;
const FILTER_KEYS = [
  'status',
  'outcome',
  'machine',
  'process',
  'material',
  'article',
  'billing',
  'unpaid',
  'group',
  'customer',
  'operator',
] as const;

function StartedCell({ item }: { item: WorkItem }) {
  const phase = jobPhase(item.status);
  if (phase === 'planned') return <span className="mj-secondary">Planned</span>;
  return (
    <div className="mj-cell-stack">
      <span>{formatDate(item.startedAt)}</span>
      <span className="mj-secondary">
        {formatTime(item.startedAt)} · {spanText(item.startedAt, item.endsAt, phase === 'running')}
      </span>
    </div>
  );
}

/** Adds what a link put into a filter and the choices do not name: several values, or one that is no longer offered. */
function withLinked(options: { id: string; label: string }[], value: string, label: string) {
  if (!value || options.some((option) => option.id === value)) return options;
  const chosen = readList(value);
  const names = chosen.map(
    (id) => options.find((option) => readList(option.id)[0] === id)?.label ?? (label === 'Pricing group' ? id : null),
  );
  const known = names.filter((name) => name !== null);
  const text = known.length === names.length && names.length < 3 ? known.join(', ') : `${names.length} selected`;
  return [{ id: value, label: text }, ...options];
}

/** One combobox per filter category in the row under the toolbar; each choice applies at once. */
function JobsFilterRow({
  prefix,
  value,
  set,
  machineColumn,
  listed,
}: {
  prefix: string;
  value: (key: string) => string;
  set: (patch: Record<string, string | null>) => void;
  machineColumn: boolean;
  /** The jobs in the table, which name the people of a filter opened by its link. */
  listed: readonly WorkItem[];
}) {
  const can = useCan();
  const currentUser = useCurrentUser();
  const canLookup = canLookupJobParties(currentUser);
  const machines = useQuery({
    ...machinesQuery({ page: 1, pageSize: 100 }),
    enabled: machineColumn && can('machines.read'),
  });
  const processes = useQuery({ ...processesQuery(), enabled: machineColumn && can('machines.read') });
  const id = (key: string) => `${prefix || 'jobs'}-filter-${key}`;
  const types = useQuery({ ...materialTypesQuery(), enabled: machineColumn && can('inventory.read') });
  const groups = useQuery({ ...pricingQuery(), enabled: can('pricing.read') });
  const articleIds = readList(value('article'));
  const article = useQuery({
    ...materialQuery(articleIds[0] ?? ''),
    enabled: articleIds.length === 1 && can('inventory.read'),
  });
  /** The value may hold several choices when a link set them; the field then only says how many. */
  const select = (key: string, label: string, options: { id: string; label: string }[], placeholder: string) => (
    <FuzzySelectField
      key={key}
      id={id(key)}
      titleText={label}
      placeholder={placeholder}
      size="md"
      options={withLinked(options, value(key), label)}
      value={value(key) || null}
      onChange={(next) => set({ [key]: next })}
    />
  );
  const customerId = value('customer');
  const operatorId = value('operator');
  const chosenCustomer = useMemo(
    () =>
      customerId
        ? (listed.map((item) => item.customer).find((item) => item?.id === customerId) ?? {
            kind: 'person' as const,
            id: customerId,
            displayName: 'Selected recipient',
            pricingGroupAssignmentVersion: 0,
          })
        : null,
    [customerId, listed],
  );
  const chosenOperator = useMemo(
    () =>
      operatorId
        ? (listed.map((item) => item.operator).find((item) => item?.personId === operatorId) ?? {
            personId: operatorId,
            displayName: 'Selected operator',
          })
        : null,
    [operatorId, listed],
  );
  return (
    <div className="jobs-filters" role="group" aria-label="Filters">
      <PeriodField id={id('period')} values={value} onChange={set} />
      {select('status', 'Status', statusFilterOptions, 'Any status')}
      {select('outcome', 'Outcome', outcomeFilterOptions, 'Any outcome')}
      {machineColumn &&
        select(
          'machine',
          'Machine',
          (machines.data?.items ?? [])
            .filter((machine) => machine.status !== 'retired')
            .map((machine) => ({ id: machine.id, label: machine.name })),
          'Any machine',
        )}
      {machineColumn &&
        select(
          'process',
          'Process',
          (processes.data?.items ?? [])
            .filter((process) => process.active)
            .map((process) => ({ id: process.id, label: process.name })),
          'Any process',
        )}
      {machineColumn &&
        select(
          'material',
          'Material',
          (types.data ?? []).filter((type) => type.active).map((type) => ({ id: type.id, label: type.name })),
          'Any material',
        )}
      {articleIds.length > 0 &&
        select(
          'article',
          'Article',
          article.data ? [{ id: article.data.id, label: article.data.name }] : [],
          'Any article',
        )}
      {select('billing', 'Billing', billingFilterOptions, 'Any billing')}
      {can('orders.read') && select('unpaid', 'Payment', [{ id: 'yes', label: 'Not paid' }], 'Any payment')}
      {(can('pricing.read') || value('group')) &&
        select(
          'group',
          'Pricing group',
          (groups.data?.items ?? []).map((group) => ({ id: writeList([group.name]), label: group.name })),
          'Any pricing group',
        )}
      {canLookup && (
        <PersonPicker<BillingParty>
          id={id('customer')}
          titleText="Recipient"
          placeholder="Any recipient"
          size="md"
          source={billingPartySource}
          value={chosenCustomer}
          onChange={(item) => set({ customer: item?.id ?? null })}
        />
      )}
      {canLookup && (
        <PersonPicker<Operator>
          id={id('operator')}
          titleText="Operator"
          placeholder="Any operator"
          size="md"
          source={operatorSource}
          value={chosenOperator}
          onChange={(item) => set({ operator: item?.personId ?? null })}
        />
      )}
    </div>
  );
}

/**
 * The jobs table of the Workshop: the strip of runs reported by machines without a job above a server-paged table
 * of jobs only (machine, job, recipient and operator, start and runtime, billing, attention flag). Search, the filter
 * row, sort and page live in the URL. Reusable on a machine's page with `machineId` and without the machine column.
 */
export function JobsTable({
  machineColumn = true,
  machineId,
  attention,
  urlPrefix = '',
  selected,
  onSelect,
}: JobsTableProps) {
  const can = useCan();
  const navigate = useNavigate();
  const panelFits = useListPanelLayout();
  const table = useServerTableState(urlPrefix, { key: 'started', direction: 'DESC' });
  const { url } = table;
  const period = periodOf(Object.fromEntries(PERIOD_KEYS.map((key) => [key, url.list(key)])));
  const activeFilters = FILTER_KEYS.filter((key) => url.get(key)).length + (period.preset === 'all' ? 0 : 1);
  const [filtersOpen, setFiltersOpen] = useState(activeFilters > 0);
  const [jobOpen, setJobOpen] = useState(false);
  const [searchKey, setSearchKey] = useState(0);
  const searchTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(searchTimer.current), []);
  const canCreate = can('machine_jobs.create');
  const canDelete = can('machine_jobs.delete');
  const machines = useQuery({ ...machinesQuery({ page: 1, pageSize: 100 }), enabled: can('machines.read') });

  const statuses = statusesFor(url.get('status'), url.get('outcome'));
  const processIds = machineColumn ? readList(url.get('process')) : [];
  const processMachines = processIds.length
    ? (machines.data?.items ?? [])
        .filter((machine) => processIds.includes(machine.process.id))
        .map((machine) => machine.id)
    : null;
  const machineFilter = machineId ? [machineId] : machineColumn ? readList(url.get('machine')) : [];
  const machineIds = machineFilter.length
    ? machineFilter.filter((id) => !processMachines || processMachines.includes(id))
    : processMachines;
  const listed = (key: string) => {
    const values = readList(url.get(key));
    return values.length ? values : undefined;
  };
  const sortKey = SORT_KEYS[table.sort.key] ?? 'startedAt';
  const params: ListMachineLogbookWorkItemsParams = {
    search: table.search || undefined,
    status: statuses ?? undefined,
    machineId: machineIds ?? undefined,
    ...periodInstants(period),
    billing: listed('billing') as JobBillingState[] | undefined,
    unpaid: (can('orders.read') && url.get('unpaid') === 'yes') || undefined,
    materialTypeId: machineColumn ? listed('material') : undefined,
    materialId: listed('article'),
    pricingGroup: listed('group'),
    attention: attention || undefined,
    customerId: url.get('customer') || undefined,
    operatorPersonId: url.get('operator') || undefined,
    sort: sortKey,
    direction: table.sort.direction === 'ASC' ? 'asc' : 'desc',
    page: table.page,
    pageSize: table.pageSize,
  };
  // Filters that exclude each other (planned and successful, a machine outside the process) match nothing.
  const impossible = statuses === null || (machineIds !== null && machineIds.length === 0);
  const query = useQuery({
    ...workItemsQuery(params),
    enabled: !impossible,
    placeholderData: keepPreviousData,
    // Runs reported by connectors appear without a reload.
    refetchInterval: WORK_REFRESH_MS,
  });
  const loading = query.isPending && !impossible;
  const rows = impossible ? [] : (query.data?.items ?? []);
  const total = impossible ? 0 : (query.data?.total ?? 0);
  const searching = Boolean(table.search) || activeFilters > 0;

  const open = (selection: JobsSelection) => {
    if (panelFits && onSelect) onSelect(selection);
    else
      void navigate(
        selection.kind === 'job' ? machineLogbookPaths.job(selection.id) : machineLogbookPaths.run(selection.id),
      );
  };
  const headers = [
    { key: 'job', header: 'Job' },
    ...(machineColumn ? [{ key: 'machine', header: 'Machine' }] : []),
    { key: 'recipient', header: 'Recipient' },
    { key: 'started', header: 'Started' },
    { key: 'billing', header: 'Billing' },
    { key: 'attention', header: 'Needs attention' },
  ];
  const sortable = new Set(['machine', 'job', 'recipient', 'started']);
  const sortBy = (key: string) =>
    table.setSort(
      table.sort.key === key
        ? { key, direction: table.sort.direction === 'ASC' ? 'DESC' : 'ASC' }
        : { key, direction: key === 'started' ? 'DESC' : 'ASC' },
    );
  const clearFilters = () => {
    url.clear(['q', ...FILTER_KEYS, ...PERIOD_KEYS]);
    setSearchKey((value) => value + 1);
  };

  return (
    <div className="jobs-list">
      <UnassignedRunsStrip machineId={machineId} selected={selected} onOpen={open} canDelete={canDelete} />
      <DataTable rows={rows.map((row) => ({ id: row.id }))} headers={headers} size="lg">
        {({ rows: tableRows, headers: tableHeaders, getTableProps, getRowProps }) => (
          <TableContainer className="mj-table-container list-table jobs-table">
            <TableToolbar aria-label="Jobs table toolbar" data-guide="workshop-jobs-toolbar">
              <TableToolbarContent>
                <TableToolbarSearch
                  key={searchKey}
                  id={`${urlPrefix || 'jobs'}-search`}
                  labelText="Search jobs"
                  placeholder="Search jobs"
                  persistent
                  defaultValue={table.search}
                  onChange={(_event, value) => {
                    window.clearTimeout(searchTimer.current);
                    searchTimer.current = window.setTimeout(() => url.set({ q: value || null }), 300);
                  }}
                  onClear={() => {
                    window.clearTimeout(searchTimer.current);
                    url.set({ q: null });
                  }}
                />
                <IconButton
                  kind="ghost"
                  size="lg"
                  label={
                    activeFilters
                      ? `${filtersOpen ? 'Hide' : 'Show'} filters (${activeFilters} active)`
                      : `${filtersOpen ? 'Hide' : 'Show'} filters`
                  }
                  align="bottom"
                  isSelected={filtersOpen || activeFilters > 0}
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen((value) => !value)}
                >
                  <Filter />
                </IconButton>
                {canCreate && (
                  <Button
                    kind="primary"
                    size="lg"
                    renderIcon={Add}
                    onClick={() => setJobOpen(true)}
                    data-guide="workshop-new-job"
                  >
                    New job
                  </Button>
                )}
              </TableToolbarContent>
            </TableToolbar>
            {filtersOpen && (
              <div className="jobs-filters__bar">
                <JobsFilterRow
                  prefix={urlPrefix}
                  machineColumn={machineColumn && !machineId}
                  value={(key) => url.get(key)}
                  set={url.set}
                  listed={query.data?.items ?? NO_JOBS}
                />
                {activeFilters > 0 && (
                  <Button kind="ghost" size="md" onClick={() => url.clear([...FILTER_KEYS, ...PERIOD_KEYS])}>
                    Clear all
                  </Button>
                )}
              </div>
            )}
            <StickyHeadTable {...getTableProps()} aria-label="Jobs">
              <TableHead>
                <TableRow>
                  {tableHeaders.map((header) => {
                    const className = columnClassName(header.key);
                    if (header.key === 'attention')
                      return (
                        <TableHeader key={header.key} className={className}>
                          <span className="cds--visually-hidden">{header.header}</span>
                        </TableHeader>
                      );
                    return sortable.has(header.key) ? (
                      <TableHeader
                        key={header.key}
                        className={className}
                        isSortable
                        isSortHeader={table.sort.key === header.key}
                        sortDirection={table.sort.key === header.key ? table.sort.direction : 'NONE'}
                        onClick={() => sortBy(header.key)}
                      >
                        {header.header}
                      </TableHeader>
                    ) : (
                      <TableHeader key={header.key} className={className}>
                        {header.header}
                      </TableHeader>
                    );
                  })}
                </TableRow>
              </TableHead>
              <TableBody>
                {loading && <TableRowsSkeleton columns={headers.map((header) => columnClassName(header.key))} />}
                {tableRows.map((tableRow) => {
                  const item = rows.find((row) => row.id === tableRow.id);
                  if (!item) return null;
                  const { key, ...rowProps } = getRowProps({ row: tableRow });
                  const isSelected = selected?.kind === 'job' && selected.id === item.id;
                  return (
                    <TableRow
                      key={key}
                      {...rowProps}
                      isSelected={isSelected}
                      aria-selected={isSelected || undefined}
                      data-guide={tableRow.id === tableRows[0]?.id ? 'workshop-job-row' : undefined}
                      className="mj-row-clickable"
                      onClick={(event: MouseEvent<HTMLElement>) => {
                        if (!(event.target as HTMLElement).closest('a, button, input'))
                          open({ kind: 'job', id: item.id });
                      }}
                    >
                      <TableCell className="list-main list-name">
                        <div className="mj-cell-stack">
                          <CarbonLink as={Link} to={machineLogbookPaths.job(item.id)}>
                            {workItemName(item)}
                          </CarbonLink>
                          <span className="mj-secondary">
                            {workItemName(item) !== item.displayId && item.displayId}
                            {machineColumn && <span className="mj-show-narrow"> · {item.machineName}</span>}
                          </span>
                        </div>
                      </TableCell>
                      {machineColumn && <TableCell className="mj-hide-narrow list-side">{item.machineName}</TableCell>}
                      <TableCell className="mj-hide-narrow list-side">
                        <div className="mj-cell-stack">
                          <span>{item.customer?.displayName ?? '—'}</span>
                          {item.operator && <span className="mj-secondary">{item.operator.displayName}</span>}
                        </div>
                      </TableCell>
                      <TableCell>
                        <StartedCell item={item} />
                      </TableCell>
                      <TableCell className="mj-hide-narrow">
                        <BillingText status={item.status} billing={item.billing} />
                      </TableCell>
                      <TableCell className={attentionColumnClassName}>
                        <AttentionFlag attention={item.attention} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </StickyHeadTable>
            {query.isError && (
              <EmptyState title="Jobs could not be loaded" description="Reload the page to try again." />
            )}
            {!query.isError &&
              (query.isSuccess || impossible) &&
              total === 0 &&
              (searching ? (
                <EmptyState
                  title="No jobs match"
                  description="Try different search terms or filters."
                  action={
                    <Button kind="tertiary" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  title="No jobs yet"
                  description="Jobs appear here when staff create them or claim a run a machine reported."
                  action={
                    canCreate ? (
                      <Button kind="tertiary" onClick={() => setJobOpen(true)}>
                        New job
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            <ListPagination
              page={table.page}
              pageSize={table.pageSize}
              totalItems={total}
              // Nothing is counted yet, which is not the same as no jobs.
              itemRangeText={(min, max, all) => (loading ? '' : `${min}–${max} of ${all} items`)}
              onChange={({ page, pageSize }) => url.set({ page: String(page), pageSize: String(pageSize) })}
            />
          </TableContainer>
        )}
      </DataTable>
      {canCreate && (
        <JobFormModal
          open={jobOpen}
          onClose={() => setJobOpen(false)}
          mode="create"
          initialValues={machineId ? { machineId } : undefined}
        />
      )}
    </div>
  );
}
