// The runs of one machine: the table of Workshop > Jobs (search, filters, sorting, pages, panel) with runs as rows.
import { useState } from 'react';
import { Button, IconButton, Link as CarbonLink, Pagination, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, TableToolbar, TableToolbarContent, TableToolbarSearch } from '@carbon/react';
import { Add, ArrowRight, CheckmarkFilled, ErrorFilled, Filter, InProgress, UnknownFilled } from '@carbon/icons-react';
import { AttentionFlag, attentionColumnClassName } from '../src/app/components/AttentionFlag';
import { DetailPanel, DetailPanelHead, DetailPanelSection } from '../src/app/components/DetailPanel';
import { Fact, FactsGrid } from '../src/app/components/Facts';
import { FuzzySelectField } from '../src/app/components/FuzzyComboBox';
import { ListWithPanel, useListPanelLayout } from '../src/app/components/ListWithPanel';
import { EmptyState } from '../src/app/PageState';
import { formatDate, formatTime } from '../src/app/dateTime';
import { useNotify } from '../src/app/toasts';
import { formatDuration } from '../src/features/machinelogbook/shared/format';
import { stateOf, type Machine } from './model';
import { Bar } from './parts';

type Outcome = 'running' | 'check' | 'ok' | 'failed' | 'none';
type Run = { id: string; ref: string; name: string; job: string | null; who: string; operator: string; start: string; end: string | null; seconds: number; material: string; outcome: Outcome; why?: string };

const OUTCOME: Record<Outcome, { text: string; icon: typeof ErrorFilled; tone: string }> = {
  running: { text: 'Running', icon: InProgress, tone: 'running' },
  check: { text: 'Still running?', icon: UnknownFilled, tone: 'check' },
  ok: { text: 'Successful', icon: CheckmarkFilled, tone: 'free' },
  failed: { text: 'Failed', icon: ErrorFilled, tone: 'broken' },
  none: { text: 'Not recorded', icon: UnknownFilled, tone: 'check' },
};

const NAMES = ['Lamp shade', 'Cable clips', 'Name plates', 'Phone stand', 'Test piece', 'Drawer handles', 'Robot arm, part 3', 'Gift box', 'Sensor housing', 'Coasters'];
const PEOPLE = ['Alex Brunner', 'Mia Gruber', 'Jonas Bauer', 'Nico Maier', 'Lea Winter'];
const HOUR = 3_600_000;
/** The day of the last run, from the text the list shows */
const LAST: Record<string, string> = { 'Last job yesterday': '2026-12-24', 'Last job 2 days ago': '2026-12-23', 'Last job in March': '2026-03-18' };
const lastDay = (m: Machine) => LAST[m.idle] ?? (/\d+ Dec/.exec(m.idle) ? `2026-12-${/\d+/.exec(m.idle)![0].padStart(2, '0')}` : '2026-12-24');
/** Sample runs: the known results of the machine, continued backwards */
function runsOf(m: Machine): Run[] {
  if (!m.runs.length) return [];
  const seed = m.name.length;
  const newest = [...m.runs].reverse();
  const printer = Boolean(m.slots);
  const done = Array.from({ length: 28 + (seed % 9) }, (_, i): Run => {
    const seconds = (25 + ((i * 47 + seed * 13) % 290)) * 60;
    const start = new Date(new Date(`${lastDay(m)}T${String(9 + ((i * 3 + seed) % 8)).padStart(2, '0')}:${String((i * 17) % 60).padStart(2, '0')}:00+01:00`).getTime() - (i + Math.floor(i / 3)) * 24 * HOUR);
    const ok = newest[i % newest.length];
    const own = !(printer && i === 1);
    return {
      id: `${m.id}-${i}`, ref: `R-2026-${String(1840 - i * 7 - seed).padStart(6, '0')}`, name: NAMES[(i * 3 + seed) % 10], job: own ? `J-2026-${String(960 - i * 4 - seed).padStart(6, '0')}` : null,
      who: own ? PEOPLE[(i * 2 + seed) % 5] : '', operator: own ? PEOPLE[(i + seed + 1) % 5] : '', start: start.toISOString(), end: new Date(start.getTime() + seconds * 1000).toISOString(), seconds,
      material: printer ? `${18 + ((i * 31 + seed) % 210)} g ${i % 3 ? 'PLA Basic' : 'PETG HF'}` : 'None recorded', outcome: !printer && i === 2 ? 'none' : ok ? 'ok' : 'failed', why: ok ? undefined : printer ? 'Print came off the plate' : 'Stopped by hand',
    };
  });
  if (!m.now) return done;
  const overdue = stateOf(m) === 'check';
  const start = overdue ? '2026-12-01T07:20:00Z' : '2026-12-25T12:10:00+01:00';
  return [{ id: `${m.id}-now`, ref: 'R-2026-001852', name: m.now.job, job: 'J-2026-000968', who: m.now.person, operator: 'Jana Lehner', start, end: null, seconds: overdue ? 34_200 : 9_300, material: printer ? '142 g PLA Basic' : 'None recorded', outcome: overdue ? 'check' : 'running' }, ...done.map((r) => (overdue ? { ...r, start: new Date(new Date(r.start).getTime() - 24 * HOUR).toISOString(), end: r.end && new Date(new Date(r.end).getTime() - 24 * HOUR).toISOString() } : r))];
}

const attentionOf = (r: Run) => [
  ...(r.job ? [] : [{ code: 'job', message: 'Not assigned to a job yet' }]),
  ...(r.outcome === 'none' ? [{ code: 'outcome', message: 'Outcome not recorded' }] : []),
  ...(r.outcome === 'check' ? [{ code: 'check', message: 'Should have ended long ago' }] : []),
];
function Result({ run }: { run: Run }) {
  const { text, icon: Icon, tone } = OUTCOME[run.outcome];
  return <span className={`mc-status mc-status--${tone}`}><Icon aria-hidden="true" />{text}</span>;
}
const when = (value: string) => `${formatDate(value)} ${formatTime(value)}`;
const live = (r: Run) => r.outcome === 'running' || r.outcome === 'check';

function RunPanel({ run: r, machine: m }: { run: Run; machine: Machine }) {
  const notify = useNotify();
  const same = () => notify({ kind: 'info', title: 'This part stays as it is' });
  return (
    <DetailPanel>
      <DetailPanelHead title={r.name} meta={r.ref} secondary={r.job ? `${r.who} · ${r.operator}` : 'Reported by the printer, not assigned'} helper={<Result run={r} />} actions={<AttentionFlag attention={attentionOf(r)} align="left" />} />
      <div className="mc-buttons">
        {!r.job && <Button size="md" renderIcon={Add} onClick={same}>Claim</Button>}
        <Button kind={r.job ? 'primary' : 'tertiary'} size="md" renderIcon={ArrowRight} onClick={same}>Open run</Button>
      </div>
      {live(r) && m.now && <Bar share={m.now.progress} label={`${r.name}, progress`} />}
      <FactsGrid columns={2}>
        <Fact label="Job">{r.job ? <CarbonLink href="#" onClick={(event: React.MouseEvent) => { event.preventDefault(); same(); }}>{r.job}</CarbonLink> : 'None'}</Fact>
        <Fact label="Material">{r.material}</Fact>
        <Fact label="Started">{when(r.start)}</Fact>
        <Fact label={live(r) ? 'Expected end' : 'Ended'}>{r.end ? when(r.end) : (m.now?.ends ?? '')}</Fact>
        <Fact label="Runtime">{formatDuration(r.seconds)}{live(r) && ' so far'}</Fact>
        <Fact label="Recorded">{m.slots ? 'By the printer' : 'By hand'}</Fact>
      </FactsGrid>
      {r.why && <DetailPanelSection title="Why it failed"><p>{r.why}</p></DetailPanelSection>}
    </DetailPanel>
  );
}

type Key = 'name' | 'who' | 'start' | 'outcome';
const COLS: { key: Key; header: string; className?: string }[] = [{ key: 'name', header: 'Run' }, { key: 'who', header: 'Recipient', className: 'mj-hide-narrow' }, { key: 'start', header: 'Started' }, { key: 'outcome', header: 'Outcome' }];
export function Runs({ machine: m }: { machine: Machine }) {
  const fits = useListPanelLayout();
  const notify = useNotify();
  const [all] = useState(() => runsOf(m));
  const [query, setQuery] = useState('');
  const [filtering, setFiltering] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [assigned, setAssigned] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: Key; direction: 'ASC' | 'DESC' }>({ key: 'start', direction: 'DESC' });
  const [{ page, pageSize }, setPage] = useState({ page: 1, pageSize: 10 });
  const [picked, setPicked] = useState<string | null>(null);
  const first = () => setPage((now) => ({ ...now, page: 1 }));
  const active = [outcome, who, assigned].filter(Boolean).length;
  const clear = () => { setOutcome(null); setWho(null); setAssigned(null); first(); };
  const matching = all
    .filter((r) => (!outcome || r.outcome === outcome) && (!who || r.who === who) && (!assigned || (assigned === 'yes') === Boolean(r.job)) && `${r.name} ${r.ref} ${r.job ?? ''} ${r.who} ${r.operator}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a[sort.key].localeCompare(b[sort.key]) * (sort.direction === 'ASC' ? 1 : -1));
  const rows = matching.slice((page - 1) * pageSize, page * pageSize);
  const selected = rows.find((r) => r.id === picked) ?? rows[0];
  const open = (r: Run) => (fits ? setPicked(r.id) : notify({ kind: 'info', title: 'The page of a run stays as it is' }));
  const field = (id: string, titleText: string, placeholder: string, options: { id: string; label: string }[], value: string | null, set: (id: string | null) => void) => (
    <FuzzySelectField id={`runs-${id}`} titleText={titleText} placeholder={placeholder} size="md" options={options} value={value} onChange={(next) => { set(next); first(); }} />
  );
  const people = [...new Set(all.map((r) => r.who).filter(Boolean))].sort();
  return (
    <ListWithPanel panelLabel="Run details" panel={selected ? <RunPanel key={selected.id} run={selected} machine={m} /> : <DetailPanel><EmptyState title="No run selected" description="Select a run to see its details here." /></DetailPanel>}>
      <TableContainer className="mj-table-container jobs-table mc-runs">
        <TableToolbar aria-label="Runs table toolbar">
          <TableToolbarContent>
            <TableToolbarSearch persistent labelText="Search runs" placeholder="Search runs" onChange={(event) => { setQuery(typeof event === 'string' ? event : event.target.value); first(); }} />
            <IconButton kind="ghost" size="lg" align="bottom-end" label={`${filtering ? 'Hide' : 'Show'} filters${active ? ` (${active} active)` : ''}`} isSelected={filtering || active > 0} aria-expanded={filtering} onClick={() => setFiltering(!filtering)}><Filter /></IconButton>
          </TableToolbarContent>
        </TableToolbar>
        {filtering && (
          <div className="jobs-filters__bar">
            <div className="jobs-filters" role="group" aria-label="Filters">
              {field('outcome', 'Outcome', 'Any outcome', (Object.keys(OUTCOME) as Outcome[]).filter((o) => all.some((r) => r.outcome === o)).map((o) => ({ id: o, label: OUTCOME[o].text })), outcome, setOutcome)}
              {field('who', 'Recipient', 'Any recipient', people.map((name) => ({ id: name, label: name })), who, setWho)}
              {field('job', 'Job', 'With or without', [{ id: 'yes', label: 'Assigned to a job' }, { id: 'no', label: 'Not assigned' }], assigned, setAssigned)}
            </div>
            {active > 0 && <Button kind="ghost" size="md" onClick={clear}>Clear all</Button>}
          </div>
        )}
        <Table size="lg" aria-label="Runs">
          <TableHead><TableRow>
            {COLS.map(({ key, header, className }) => (
              <TableHeader key={key} className={className} isSortable isSortHeader={sort.key === key} sortDirection={sort.key === key ? sort.direction : 'NONE'} onClick={() => { setSort({ key, direction: sort.key === key ? (sort.direction === 'ASC' ? 'DESC' : 'ASC') : key === 'start' ? 'DESC' : 'ASC' }); first(); }}>{header}</TableHeader>
            ))}
            <TableHeader className={attentionColumnClassName}><span className="cds--visually-hidden">Needs attention</span></TableHeader>
          </TableRow></TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} isSelected={fits && selected?.id === r.id} className="mj-row-clickable" onClick={(event: React.MouseEvent<HTMLElement>) => { if (!(event.target as HTMLElement).closest('a, button')) open(r); }}>
                <TableCell><div className="mj-cell-stack"><CarbonLink href="#" onClick={(event: React.MouseEvent) => { event.preventDefault(); open(r); }}>{r.name}</CarbonLink><span className="mj-secondary">{r.ref}</span></div></TableCell>
                <TableCell className="mj-hide-narrow">{r.job ? <div className="mj-cell-stack"><span>{r.who}</span><span className="mj-secondary">{r.operator}</span></div> : <span className="mj-secondary">Not assigned</span>}</TableCell>
                <TableCell><div className="mj-cell-stack"><span>{when(r.start)}</span><span className="mj-secondary">{formatDuration(r.seconds)}{live(r) && ' so far'}</span></div></TableCell>
                <TableCell><Result run={r} /></TableCell>
                <TableCell className={attentionColumnClassName}><AttentionFlag attention={attentionOf(r)} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!matching.length && (all.length ? <EmptyState title="No runs match" description="Try different search terms or filters." action={active > 0 ? <Button kind="tertiary" onClick={clear}>Clear filters</Button> : undefined} /> : <EmptyState title="No runs yet" description="Runs appear here when the machine reports them or somebody records one." />)}
        <Pagination page={page} pageSize={pageSize} pageSizes={[10, 25, 50]} totalItems={matching.length} onChange={setPage} />
      </TableContainer>
    </ListWithPanel>
  );
}
