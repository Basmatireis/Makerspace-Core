import {
  Button,
  DataTable,
  RadioButton,
  RadioButtonGroup,
  Select,
  SelectItem,
  Stack,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableToolbar,
  TableToolbarContent,
  TableToolbarSearch,
  Tile,
} from '@carbon/react';
import { StickyHeadTable } from '../../app/components/StickyHeadTable';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { AuditActorType } from '../../api/generated/models';
import { LoadingSkeleton } from '../../app/LoadingSkeleton';
import { BatchFilter, type FilterCategory, type FilterValues } from '../../app/BatchFilter';
import { FilterTags } from '../../app/components/FilterTags';
import { PERIOD_KEYS, periodCategory, periodOf } from '../../app/components/periodCategory';
import { periodInstants } from '../../app/period';
import { PageShell } from '../../app/PageShell';
import { ErrorState } from '../../app/PageState';
import { formatDateTime } from '../../app/dateTime';
import { actionLabels, presentAction, presentActor, presentTarget, resourceLabels } from './presentation';
import { activityQuery, type ActivityFilters } from './queries';

const headers = [
  { key: 'time', header: 'Time' },
  { key: 'actor', header: 'Actor' },
  { key: 'action', header: 'Action' },
  { key: 'target', header: 'Target' },
];
const FILTER_KEYS = [...PERIOD_KEYS, 'actorType', 'action', 'resourceType'];
const ACTOR_TYPES: Record<string, string> = {
  user: 'Users',
  system: 'System',
  device: 'Devices',
  unknown: 'Unavailable actors',
};
const sortedLabels = (labels: Record<string, string>) =>
  Object.entries(labels).sort((left, right) => left[1].localeCompare(right[1]));

/** The action and target lists are long, so they are single-choice selects inside the filter panel instead of check lists. */
const selectCategory = (
  key: string,
  label: string,
  anyLabel: string,
  labels: Record<string, string>,
): FilterCategory => ({
  key,
  label,
  render: ({ idPrefix, staged, set }) => (
    <Select
      id={`${idPrefix}-select`}
      labelText={label}
      hideLabel
      value={staged[key]?.[0] ?? ''}
      onChange={(event) => set(key, event.target.value ? [event.target.value] : [])}
    >
      <SelectItem value="" text={anyLabel} />
      {sortedLabels(labels).map(([value, text]) => (
        <SelectItem key={value} value={value} text={text} />
      ))}
    </Select>
  ),
  describe: (values) => labels[values[key]?.[0]] ?? values[key]?.[0] ?? null,
});

const filterCategories: FilterCategory[] = [
  periodCategory(),
  {
    key: 'actorType',
    label: 'Actor type',
    render: ({ idPrefix, staged, set }) => (
      <RadioButtonGroup
        legendText={<span className="cds--visually-hidden">Actor type</span>}
        name={`${idPrefix}-radio`}
        orientation="vertical"
        valueSelected={staged.actorType?.[0] ?? ''}
        onChange={(value) => set('actorType', value ? [String(value)] : [])}
      >
        <RadioButton id={`${idPrefix}-any`} value="" labelText="All actor types" />
        {Object.entries(ACTOR_TYPES).map(([value, text]) => (
          <RadioButton key={value} id={`${idPrefix}-${value}`} value={value} labelText={text} />
        ))}
      </RadioButtonGroup>
    ),
    describe: (values) => ACTOR_TYPES[values.actorType?.[0]] ?? null,
  },
  selectCategory('action', 'Action', 'All actions', actionLabels),
  selectCategory('resourceType', 'Target type', 'All target types', resourceLabels),
];

export function ActivityPage() {
  const [params, setParams] = useSearchParams();
  const applied = Object.fromEntries(
    FILTER_KEYS.map((key) => [key, params.get(key) ? [params.get(key) as string] : []]),
  );
  const { from: occurredFrom, to: end } = periodInstants(periodOf(applied));
  const filters: ActivityFilters = {
    occurredFrom,
    // The log includes its upper bound, so the period stops just before the next day.
    occurredTo: end && new Date(Date.parse(end) - 1).toISOString(),
    action: params.get('action') || undefined,
    actorType: (params.get('actorType') || undefined) as AuditActorType | undefined,
    actorSearch: params.get('actorSearch') || undefined,
    resourceType: params.get('resourceType') || undefined,
  };
  const query = useInfiniteQuery(activityQuery(filters));
  const updateFilter = (patch: Record<string, string | null>) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  };
  const applyFilters = (values: FilterValues) =>
    updateFilter(Object.fromEntries(FILTER_KEYS.map((key) => [key, values[key]?.[0] ?? null])));
  const events = query.data?.pages.flatMap((page) => page.items) ?? [];
  const rows = events.map((event) => ({
    id: event.id,
    time: formatDateTime(event.occurredAt),
    actor: presentActor(event),
    action: presentAction(event),
    target: presentTarget(event),
  }));

  return (
    <PageShell title="Audit Log" width="wide" className="activity-page table-page">
      <TableContainer className="list-table">
        <TableToolbar aria-label="Audit Log table toolbar">
          <FilterTags categories={filterCategories} values={applied} onChange={applyFilters} />
          <TableToolbarContent>
            <TableToolbarSearch
              id="activity-actor-search"
              labelText="Search current actor name"
              placeholder="Search actor name"
              persistent
              value={filters.actorSearch ?? ''}
              onChange={(_event, value) => updateFilter({ actorSearch: value ?? '' })}
              onClear={() => updateFilter({ actorSearch: null })}
            />
            <BatchFilter
              id="activity"
              label="Audit Log"
              categories={filterCategories}
              applied={applied}
              onApply={applyFilters}
              onReset={() => applyFilters({})}
            />
          </TableToolbarContent>
        </TableToolbar>
        {query.isPending && <LoadingSkeleton kind="table" label="Loading activity" />}
        {query.isError && (
          <ErrorState
            title="Unable to load activity"
            message="Check the connection and try again."
            onRetry={() => void query.refetch()}
          />
        )}
        {query.data && events.length === 0 && (
          <Tile className="activity-empty">
            <h2>No activity found</h2>
            <p>Try changing the current filters.</p>
          </Tile>
        )}
        {query.data && events.length > 0 && (
          <Stack gap={4}>
            <DataTable rows={rows} headers={headers}>
              {({ rows: tableRows, headers: tableHeaders, getHeaderProps, getRowProps, getTableProps }) => (
                <StickyHeadTable {...getTableProps()} tabIndex={0} aria-label="Audit Log">
                  <TableHead>
                    <TableRow>
                      {tableHeaders.map((header) => (
                        <TableHeader {...getHeaderProps({ header })} key={header.key}>
                          {header.header}
                        </TableHeader>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {tableRows.map((row) => (
                      <TableRow {...getRowProps({ row })} key={row.id}>
                        {row.cells.map((cell) => (
                          <TableCell key={cell.id}>{String(cell.value)}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </StickyHeadTable>
              )}
            </DataTable>
            {query.hasNextPage && (
              <Button kind="tertiary" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                {query.isFetchingNextPage ? 'Loading more…' : 'Load more activity'}
              </Button>
            )}
          </Stack>
        )}
      </TableContainer>
    </PageShell>
  );
}
