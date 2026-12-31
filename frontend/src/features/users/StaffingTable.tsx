import {
  Button,
  Pagination,
  TableBatchAction,
  TableBatchActions,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableSelectAll,
  TableSelectRow,
  TableToolbar,
  TableToolbarContent,
  TableToolbarSearch,
  Tag,
} from '@carbon/react';
import { StickyHeadTable } from '../../app/components/StickyHeadTable';
import { Download, Locked, Unlocked, UserFollow, WarningFilled } from '@carbon/icons-react';
import type { SupervisorRow } from '../../api/generated/models';
import { EmptyState } from '../../app/PageState';
import { TableFilters } from '../../app/components/TableFilters';
import { formatDate } from '../../app/dateTime';
import { AccessLabel, DayPips, InitialsAvatar } from './StaffingParts';
import {
  accessState,
  activeFilterCount,
  daysText,
  labRulesGroup,
  membershipLabel,
  nextOpenDayText,
  type FilterDef,
  type FilterKey,
  type SortKey,
  type SortState,
  type StaffingFilterValues,
} from './staffing';

const PAGE_SIZES = [10, 25, 50, 100];

const COLUMNS: Array<{ key: SortKey | null; header: string; className?: string }> = [
  { key: 'name', header: 'Person' },
  { key: 'access', header: 'Room access' },
  { key: 'progress', header: 'Open days' },
  { key: 'next', header: 'Last and next', className: 'st-col--when' },
  { key: null, header: 'Trainings', className: 'st-col--trainings' },
];

/** One line however many trainings there are; the panel lists them all. */
function Trainings({ row }: { row: SupervisorRow }) {
  if (row.competencies.length === 0) return <span className="st-secondary">None</span>;
  const [first, ...rest] = row.competencies;
  const others = rest.map((item) => item.label).join(', ');
  return (
    <span className="st-tags" title={others || undefined}>
      <Tag size="sm" type="cool-gray">
        {first.label}
      </Tag>
      {rest.length > 0 && (
        <>
          <span aria-hidden="true">+{rest.length}</span>
          <span className="cds--visually-hidden">{others}</span>
        </>
      )}
    </span>
  );
}

type Props = {
  /** Rows after search, filters and sorting; the table slices out the current page. */
  rows: SupervisorRow[];
  filterDefs: FilterDef[];
  search: string;
  filters: StaffingFilterValues;
  sort: SortState;
  page: number;
  pageSize: number;
  selectedId: string | null;
  hasAnyRows: boolean;
  /** People whose access nobody has recorded yet. */
  unrecorded: number;
  /** The chosen rows for the batch actions; the checkboxes only show to people who may use one of them. */
  chosen: SupervisorRow[];
  can: { access: boolean; promote: boolean };
  pending: boolean;
  onChoose: (personIds: string[]) => void;
  onRecord: (hasAccess: boolean) => void;
  onPromote: () => void;
  onSearch: (value: string) => void;
  onFilters: (values: StaffingFilterValues) => void;
  onSort: (key: SortKey) => void;
  onPage: (page: number, pageSize: number) => void;
  onSelect: (personId: string) => void;
  onExport: () => void;
};

/** The people of a semester with their access and open days. A row selects the person for the detail panel. */
export function StaffingTable({
  rows,
  filterDefs,
  search,
  filters,
  sort,
  page,
  pageSize,
  selectedId,
  hasAnyRows,
  unrecorded,
  chosen,
  can,
  pending,
  onChoose,
  onRecord,
  onPromote,
  onSearch,
  onFilters,
  onSort,
  onPage,
  onSelect,
  onExport,
}: Props) {
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const filtered = search.trim() !== '' || activeFilterCount(filters) > 0;
  const selectable = can.access || can.promote;
  const chosenIds = new Set(chosen.map((row) => row.personId));
  const chosenOnPage = pageRows.filter((row) => chosenIds.has(row.personId)).length;
  const trainees = chosen.filter((row) => row.membership === 'trainee').length;
  const batching = chosen.length > 0;

  const toggleFilter = (key: FilterKey, value: string) => {
    const values = filters[key] ?? [];
    onFilters({
      ...filters,
      [key]: values.includes(value) ? values.filter((item) => item !== value) : [...values, value],
    });
  };
  const quick = (label: string, key: FilterKey, value: string) => (
    <Button
      kind="ghost"
      size="lg"
      className="st-quick"
      aria-pressed={Boolean(filters[key]?.includes(value))}
      onClick={() => toggleFilter(key, value)}
    >
      {label}
    </Button>
  );
  const choosePage = () => {
    const onPage = new Set(pageRows.map((row) => row.personId));
    const elsewhere = [...chosenIds].filter((id) => !onPage.has(id));
    onChoose(chosenOnPage === pageRows.length ? elsewhere : [...elsewhere, ...onPage]);
  };

  return (
    <TableContainer className="st-table">
      <TableToolbar aria-label="People toolbar">
        {selectable && (
          <TableBatchActions
            totalSelected={chosen.length}
            shouldShowBatchActions={batching}
            onCancel={() => onChoose([])}
            translateWithId={(id, state) =>
              id === 'carbon.table.batch.cancel' ? 'Cancel' : `${state?.totalSelected ?? 0} selected`
            }
          >
            {can.access && (
              <TableBatchAction
                tabIndex={batching ? 0 : -1}
                renderIcon={Unlocked}
                disabled={pending}
                onClick={() => onRecord(true)}
              >
                Access given
              </TableBatchAction>
            )}
            {can.access && (
              <TableBatchAction
                tabIndex={batching ? 0 : -1}
                renderIcon={Locked}
                disabled={pending}
                onClick={() => onRecord(false)}
              >
                Access taken away
              </TableBatchAction>
            )}
            {can.promote && trainees > 0 && (
              <TableBatchAction
                renderIcon={UserFollow}
                onClick={onPromote}
              >{`Make supervisor (${trainees})`}</TableBatchAction>
            )}
          </TableBatchActions>
        )}
        <TableToolbarContent aria-hidden={batching || undefined} inert={batching}>
          <TableToolbarSearch
            persistent
            id="staffing-search"
            labelText="Search people"
            placeholder="Name, role, group or training"
            value={search}
            onChange={(_event, value) => onSearch(value ?? '')}
            onClear={() => onSearch('')}
          />
          {quick('Below minimum', 'days', 'missing')}
          {quick('Trainees', 'membership', 'trainee')}
          {unrecorded > 0 && quick(`Access not recorded (${unrecorded})`, 'access', 'unknown')}
          <TableFilters label="Staffing filters" defs={filterDefs} values={filters} onChange={onFilters} />
          <Button
            kind="ghost"
            size="lg"
            hasIconOnly
            iconDescription="Export CSV"
            tooltipPosition="bottom"
            tooltipAlignment="end"
            renderIcon={Download}
            disabled={rows.length === 0}
            onClick={onExport}
            className="st-export"
          />
        </TableToolbarContent>
      </TableToolbar>
      <StickyHeadTable aria-label="People this semester" size="xl">
        <TableHead>
          <TableRow>
            {selectable && (
              <TableSelectAll
                id="staffing-select-all"
                name="staffing-select-all"
                aria-label="Select everyone on this page"
                checked={pageRows.length > 0 && chosenOnPage === pageRows.length}
                indeterminate={chosenOnPage > 0 && chosenOnPage < pageRows.length}
                onSelect={choosePage}
              />
            )}
            {COLUMNS.map(({ key, header, className }) =>
              key ? (
                <TableHeader
                  key={header}
                  className={className}
                  isSortable
                  isSortHeader={sort?.key === key}
                  sortDirection={sort?.key === key ? (sort.direction === 'asc' ? 'ASC' : 'DESC') : 'NONE'}
                  onClick={() => onSort(key)}
                >
                  {header}
                </TableHeader>
              ) : (
                <TableHeader key={header} className={className}>
                  {header}
                </TableHeader>
              ),
            )}
          </TableRow>
        </TableHead>
        <TableBody>
          {pageRows.map((row) => {
            const selected = row.personId === selectedId;
            const next = nextOpenDayText(row);
            const { todo } = row.roomAccess;
            return (
              <TableRow
                key={row.personId}
                isSelected={selected || chosenIds.has(row.personId)}
                onClick={() => onSelect(row.personId)}
              >
                {selectable && (
                  <TableSelectRow
                    id={`staffing-select-${row.personId}`}
                    name={`staffing-select-${row.personId}`}
                    aria-label={`Select ${row.name}`}
                    checked={chosenIds.has(row.personId)}
                    onSelect={(event) => {
                      event.stopPropagation();
                      onChoose(
                        chosenIds.has(row.personId)
                          ? [...chosenIds].filter((id) => id !== row.personId)
                          : [...chosenIds, row.personId],
                      );
                    }}
                  />
                )}
                <TableCell>
                  <button type="button" className="st-row-button" aria-pressed={selected}>
                    <InitialsAvatar name={row.name} />
                    <span className="st-name">
                      <span>{row.name}</span>
                      <small>
                        {[membershipLabel(row.membership), ...row.extraRoles, ...row.workingGroups].join(' · ')}
                      </small>
                      {labRulesGroup(row) === 'not_confirmed' && (
                        <small className="st-warn">
                          <WarningFilled /> Lab rules not confirmed
                        </small>
                      )}
                    </span>
                  </button>
                </TableCell>
                <TableCell>
                  <AccessLabel row={row} />
                  {todo !== 'none' && accessState(row) !== 'unknown' && (
                    <small className="st-hint">{todo === 'give' ? 'Has earned it' : 'No longer earned'}</small>
                  )}
                </TableCell>
                <TableCell>
                  <span className="st-count">
                    <span>{daysText(row)}</span>
                    {row.membership !== 'visitor' && !row.excused && <DayPips row={row} />}
                  </span>
                </TableCell>
                <TableCell className="st-col--when">
                  <span className="st-when">
                    <span className={next ? undefined : 'st-secondary'}>
                      {next ? `Next ${next}` : 'Nothing coming up'}
                    </span>
                    <small>{row.lastOpenDayAt ? `Last ${formatDate(row.lastOpenDayAt)}` : 'Never staffed'}</small>
                  </span>
                </TableCell>
                <TableCell className="st-col--trainings">
                  <Trainings row={row} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </StickyHeadTable>
      {rows.length === 0 && (
        <EmptyState
          title={filtered ? 'No people found' : 'Nobody to staff yet'}
          description={
            filtered
              ? 'Try different search terms or filters.'
              : hasAnyRows
                ? 'Nothing to show.'
                : 'Supervisors and trainees appear here. Visitors only appear while they still have room access.'
          }
        />
      )}
      <Pagination
        page={currentPage}
        pageSize={pageSize}
        totalItems={rows.length}
        pageSizes={PAGE_SIZES}
        onChange={({ page: nextPage, pageSize: nextPageSize }) => onPage(nextPage, nextPageSize)}
      />
    </TableContainer>
  );
}
