import { useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  Button,
  IconButton,
  Link as CarbonLink,
  Pagination,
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
import { StickyHeadTable } from '../../app/components/StickyHeadTable';
import {
  CheckmarkFilled,
  ErrorFilled,
  Filter,
  InProgress,
  Misuse,
  UnknownFilled,
  WarningAltFilled,
} from '@carbon/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type { MachineRun, MachineRunSource, MachineRunState } from '../../api/generated/models';
import { AttentionFlag, attentionColumnClassName } from '../../app/components/AttentionFlag';
import { DetailPanel } from '../../app/components/DetailPanel';
import { FuzzySelectField } from '../../app/components/FuzzyComboBox';
import { ListWithPanel, useListPanelLayout } from '../../app/components/ListWithPanel';
import { formatDate, formatTime } from '../../app/dateTime';
import { EmptyState } from '../../app/PageState';
import { RunPanel } from '../machinelogbook/jobs/JobsPanels';
import { runsQuery } from '../machinelogbook/queries';
import { useServerTableState } from '../machinelogbook/shared/DirectoryTable';
import { formatDuration } from '../machinelogbook/shared/format';
import { machineLogbookPaths } from '../machinelogbook/shared/paths';
import { isRunLive, runName } from '../machinelogbook/shared/status';
import { useNow } from '../machinelogbook/shared/useNow';
import '../machinelogbook/styles/jobs.scss';
import '../machinelogbook/jobs/jobs.scss';
import './machines.scss';

const REFRESH_MS = 10_000;
const PAGE_SIZES = [10, 25, 50];
const FILTER_KEYS = ['state', 'job', 'source'] as const;
const OPTIONS = {
  state: [
    { id: 'running', label: 'Running' },
    { id: 'finished', label: 'Finished' },
    { id: 'failed', label: 'Failed' },
    { id: 'cancelled', label: 'Cancelled' },
  ],
  job: [
    { id: 'yes', label: 'Assigned to a job' },
    { id: 'no', label: 'Not assigned' },
  ],
  source: [
    { id: 'recorded', label: 'By the printer' },
    { id: 'manual', label: 'By hand' },
  ],
};

// Runs that a later entry replaced are history of their job, not of the machine.
const SHOWN_STATES: MachineRunState[] = ['running', 'finished', 'failed', 'cancelled', 'unknown'];

const RESULT = {
  running: { text: 'Running', icon: InProgress, tone: 'running' },
  successful: { text: 'Successful', icon: CheckmarkFilled, tone: 'free' },
  partial_failure: { text: 'Partial failure', icon: WarningAltFilled, tone: 'limited' },
  failed: { text: 'Failed', icon: ErrorFilled, tone: 'out_of_order' },
  cancelled: { text: 'Cancelled', icon: Misuse, tone: 'none' },
  unknown: { text: 'Not recorded', icon: UnknownFilled, tone: 'check' },
};
type ResultKey = keyof typeof RESULT;

function Result({ run, now }: { run: MachineRun; now: number }) {
  const key: string = isRunLive(run, now) ? 'running' : (run.outcome ?? 'unknown');
  const { text, icon: Icon, tone } = RESULT[key in RESULT ? (key as ResultKey) : 'unknown'];
  return (
    <span className={`mc-status mc-status--${tone}`}>
      <Icon aria-hidden="true" />
      {text}
    </span>
  );
}

const attentionOf = (run: MachineRun, now: number) => [
  ...(run.job ? [] : [{ code: 'unassigned', message: 'Not assigned to a job yet' }]),
  ...(!isRunLive(run, now) && !run.outcome ? [{ code: 'outcome', message: 'Outcome not recorded' }] : []),
];

/** The runs of one machine in the table of Workshop > Jobs: search, filter row, pages, and the selected run beside it. */
export function MachineRuns({ machineId }: { machineId: string }) {
  const fits = useListPanelLayout();
  const navigate = useNavigate();
  const now = useNow();
  const { url, search, page, pageSize } = useServerTableState('runs.', { key: '', direction: 'DESC' }, PAGE_SIZES, 25);
  const [filtering, setFiltering] = useState(() => FILTER_KEYS.some((key) => url.get(key)));
  const [picked, setPicked] = useState<string | null>(null);
  const [searchKey, setSearchKey] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const query = useQuery({
    ...runsQuery({
      machineId,
      search: search || undefined,
      state: url.get('state') ? [url.get('state') as MachineRunState] : SHOWN_STATES,
      assigned: url.get('job') ? url.get('job') === 'yes' : undefined,
      source: (url.get('source') as MachineRunSource) || undefined,
      page,
      pageSize,
    }),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  });
  const rows = query.data?.items ?? [];
  const selected = rows.find((run) => run.id === picked) ?? rows[0];
  const active = FILTER_KEYS.filter((key) => url.get(key)).length;
  const open = (run: MachineRun) => {
    if (fits) setPicked(run.id);
    else void navigate(machineLogbookPaths.run(run.id));
  };
  const field = (key: (typeof FILTER_KEYS)[number], title: string, placeholder: string) => (
    <FuzzySelectField
      id={`runs-${key}`}
      titleText={title}
      placeholder={placeholder}
      size="md"
      options={OPTIONS[key]}
      value={url.get(key) || null}
      onChange={(next) => url.set({ [key]: next })}
    />
  );
  return (
    <ListWithPanel
      panelLabel="Run details"
      panel={
        selected ? (
          <RunPanel key={selected.id} runId={selected.id} onGone={() => setPicked(null)} />
        ) : (
          <DetailPanel>
            <EmptyState title="No run selected" description="Select a run to see its details here." />
          </DetailPanel>
        )
      }
    >
      <TableContainer className="mj-table-container jobs-table mc-runs">
        <TableToolbar aria-label="Runs table toolbar">
          <TableToolbarContent>
            <TableToolbarSearch
              key={searchKey}
              persistent
              labelText="Search runs"
              placeholder="Search runs"
              defaultValue={search}
              onChange={(_, value) => {
                window.clearTimeout(timer.current);
                timer.current = window.setTimeout(() => url.set({ q: value || null }), 300);
              }}
            />
            <IconButton
              kind="ghost"
              size="lg"
              align="bottom-end"
              label={`${filtering ? 'Hide' : 'Show'} filters${active ? ` (${active} active)` : ''}`}
              isSelected={filtering || active > 0}
              aria-expanded={filtering}
              onClick={() => setFiltering((value) => !value)}
            >
              <Filter />
            </IconButton>
          </TableToolbarContent>
        </TableToolbar>
        {filtering && (
          <div className="jobs-filters__bar">
            <div className="jobs-filters" role="group" aria-label="Filters">
              {field('state', 'State', 'Any state')}
              {field('job', 'Job', 'With or without')}
              {field('source', 'Recorded', 'By anybody')}
            </div>
            {active > 0 && (
              <Button kind="ghost" size="md" onClick={() => url.clear([...FILTER_KEYS])}>
                Clear all
              </Button>
            )}
          </div>
        )}
        <StickyHeadTable size="lg" aria-label="Runs">
          <TableHead>
            <TableRow>
              <TableHeader>Run</TableHeader>
              <TableHeader className="mj-hide-narrow">Job</TableHeader>
              <TableHeader>Started</TableHeader>
              <TableHeader>Outcome</TableHeader>
              <TableHeader className={attentionColumnClassName}>
                <span className="cds--visually-hidden">Needs attention</span>
              </TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((run) => (
              <TableRow
                key={run.id}
                isSelected={fits && selected?.id === run.id}
                aria-selected={(fits && selected?.id === run.id) || undefined}
                className="mj-row-clickable"
                onClick={(event: MouseEvent<HTMLElement>) => {
                  if (!(event.target as HTMLElement).closest('a, button')) open(run);
                }}
              >
                <TableCell>
                  <div className="mj-cell-stack">
                    <CarbonLink as={Link} to={machineLogbookPaths.run(run.id)}>
                      {run.fileName || !run.job?.title ? runName(run) : run.job.title}
                    </CarbonLink>
                    <span className="mj-secondary">{run.displayId}</span>
                  </div>
                </TableCell>
                <TableCell className="mj-hide-narrow">
                  {run.job ? (
                    <CarbonLink as={Link} to={machineLogbookPaths.job(run.job.id)}>
                      {run.job.title || run.job.displayId}
                    </CarbonLink>
                  ) : (
                    <span className="mj-secondary">Not assigned</span>
                  )}
                </TableCell>
                <TableCell>
                  <div className="mj-cell-stack">
                    <span>
                      {formatDate(run.startedAt)} {formatTime(run.startedAt)}
                    </span>
                    <span className="mj-secondary">
                      {formatDuration(run.durationSeconds)}
                      {isRunLive(run, now) && ' so far'}
                    </span>
                  </div>
                </TableCell>
                <TableCell>
                  <Result run={run} now={now} />
                </TableCell>
                <TableCell className={attentionColumnClassName}>
                  <AttentionFlag attention={attentionOf(run, now)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </StickyHeadTable>
        {query.isError && <EmptyState title="Runs could not be loaded" description="Reload the page to try again." />}
        {query.isSuccess &&
          query.data.total === 0 &&
          (search || active > 0 ? (
            <EmptyState
              title="No runs match"
              description="Try different search terms or filters."
              action={
                <Button
                  kind="tertiary"
                  onClick={() => {
                    url.clear(['q', ...FILTER_KEYS]);
                    setSearchKey((value) => value + 1);
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="No runs yet"
              description="Runs appear here when the machine reports them or somebody records one."
            />
          ))}
        <Pagination
          page={page}
          pageSize={pageSize}
          pageSizes={PAGE_SIZES}
          totalItems={query.data?.total ?? 0}
          onChange={(next) => url.set({ page: String(next.page), pageSize: String(next.pageSize) })}
        />
      </TableContainer>
    </ListWithPanel>
  );
}
