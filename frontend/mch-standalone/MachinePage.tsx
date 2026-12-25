import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Button, Link as CarbonLink, Select, SelectItem, TableToolbar, TableToolbarContent, TextInput, Toggle } from '@carbon/react';
import { Add, CheckmarkFilled, ErrorFilled, Printer, TrashCan } from '@carbon/icons-react';
import { toDataURL } from 'qrcode';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { StackCard } from '../src/app/components/CardList';
import { useNotify } from '../src/app/toasts';
import { PageSectionTabs } from '../src/features/machinelogbook/components/machineParts';
import { Picture } from './art';
import { LogDialog, Plans } from './Maintenance';
import { WatchButton } from './Machines';
import { canSet, GROUPS, stateOf, type Entry, type Machine } from './model';
import { Now, ReportDialog, Rows, StatusButton, StatusDialog, ToDo, Two } from './parts';
import { Slots } from './Slots';
import { useStore } from './store';

const KINDS: Record<Entry['kind'], string> = { status: 'Status', problem: 'Problem', maintenance: 'Maintenance', printer: 'Printer' };
function Log({ rows }: { machine: Machine; rows: Entry[] }) {
  return <Rows size="lg" label="History" empty="Nothing yet." groups={[{ rows }]} cols={[
    { header: 'When', className: 'mc-c-when', cell: (e) => e.at },
    { header: 'What', cell: (e) => <Two sub={KINDS[e.kind]}>{e.text}</Two> },
    { header: 'Who', className: 'mc-wide', cell: (e) => e.by ?? '' },
  ]} />;
}
type Job = { id: string; name: string; who: string; when: string; ok: boolean };
const NAMES = ['Lamp shade', 'Cable clips', 'Name plates', 'Phone stand', 'Test piece', 'Drawer handles', 'Robot arm, part 3', 'Gift box', 'Sensor housing', 'Coasters'];
const PEOPLE = ['Alex Brunner', 'Mia Gruber', 'Jonas Bauer', 'Nico Maier', 'Lea Winter'];
const DATES = ['23 Dec', '22 Dec', '20 Dec', '19 Dec', '17 Dec', '15 Dec', '12 Dec', '10 Dec', '9 Dec', '5 Dec'];
const jobsOf = (m: Machine): Job[] => [...m.runs].reverse().map((ok, i) => ({ id: `${i}`, name: NAMES[(i * 3 + m.name.length) % 10], who: PEOPLE[(i * 2 + m.name.length) % 5], when: DATES[i], ok }));
function Jobs({ machine: m, count }: { machine: Machine; count: number }) {
  return (
    <Rows size="lg" label="Jobs" empty="No jobs yet." groups={[{ rows: jobsOf(m).slice(0, count) }]} cols={[
      { header: 'Job', cell: (j) => <CarbonLink href="#" onClick={(event: React.MouseEvent) => event.preventDefault()}>{j.name}</CarbonLink> },
      { header: 'For', className: 'mc-wide', cell: (j) => j.who },
      { header: 'Date', className: 'mc-c-date', cell: (j) => j.when },
      { header: 'Result', className: 'mc-c-result', cell: (j) => <span className={`mc-status mc-status--${j.ok ? 'free' : 'broken'}`}>{j.ok ? <CheckmarkFilled aria-hidden="true" /> : <ErrorFilled aria-hidden="true" />}{j.ok ? 'Succeeded' : 'Failed'}</span> },
    ]} />
  );
}

/** Three questions in this order: what is it doing, what has to be done, what is in it and what was made. */
function Overview({ machine: m, onReport, onStatus, onTab }: { machine: Machine; onReport: () => void; onStatus: () => void; onTab: (tab: string) => void }) {
  const facts = ([['Hours', m.hours && `${m.hours} h`], ['Printer', m.connection && (m.connection === 'online' ? 'Online' : 'Offline since 1 Dec')], ['Temperature', m.temps]] as const).filter(([, value]) => value);
  return (
    <div className="mc-page">
      <section className="mc-band" aria-label="Status">
        <Picture art={m.art} size={96} />
        <Now machine={m} large />
        <div className="mc-band__side"><StatusButton machine={m} onClick={onStatus} /><WatchButton machine={m} />{facts.length > 0 && <dl className="mc-facts">{facts.map(([label, value]) => <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}</dl>}</div>
      </section>
      {m.slots && <StackCard title="Filament" className="mc-flush mc-full"><Slots machine={m} /></StackCard>}
      <div className="mc-main">
        {!m.place && <StackCard title="Latest jobs" className="mc-flush" action={<Button kind="ghost" size="sm" onClick={() => onTab('jobs')}>All jobs</Button>}><Jobs machine={m} count={5} /></StackCard>}
        {m.place && <StackCard title="Latest" className="mc-flush"><Log machine={m} rows={m.log.slice(0, 5)} /></StackCard>}
      </div>
      <div className="mc-main">
        <StackCard title="To do" action={<Button kind="ghost" size="sm" onClick={onReport}>Report a problem</Button>}><ToDo machine={m} /></StackCard>
        <StackCard title="Help">
          {m.tip && <p className="mc-tip">{m.tip}</p>}
          {m.helpers.length > 0 ? <ul className="mc-before">{m.helpers.map((h) => <li key={h.name}><span>{h.name}</span><span className="mc-quiet">{h.here ? 'Here now' : 'Not here'}</span></li>)}</ul> : <p className="mc-quiet">Nobody is trained on this yet.</p>}
          {m.links.length > 0 && <ul className="mc-links">{m.links.map((l) => <li key={l}><CarbonLink href="#" onClick={(event: React.MouseEvent) => event.preventDefault()}>{l}</CarbonLink></li>)}</ul>}
        </StackCard>
      </div>
    </div>
  );
}

const DAYS = 90;
function History({ machine: m }: { machine: Machine }) {
  const { manager } = useStore();
  const [kind, setKind] = useState<string>('Everything');
  const [logging, setLogging] = useState(false);
  const lost = m.off.filter(([, , use]) => use === 'no').reduce((sum, [, days]) => sum + days, 0);
  const limited = m.off.filter(([, , use]) => use === 'limits').reduce((sum, [, days]) => sum + days, 0);
  const rows = m.log.filter((e) => kind === 'Everything' || KINDS[e.kind] === kind);
  return (
    <div className="mc-main">
      <StackCard title="Last 90 days">
        <div className="mc-days" role="img" aria-label={`${lost} days out of use, ${limited} days with limits`}>{m.off.map(([ago, days, use]) => <i key={ago} className={use} style={{ insetInlineEnd: `${(Math.max(0, ago - days + 1) / DAYS) * 100}%`, inlineSize: `${(days / DAYS) * 100}%` }} />)}</div>
        <div className="mc-between mc-quiet"><span>26 Sep</span><span>{lost || limited ? [lost && `${lost} ${lost === 1 ? 'day' : 'days'} out of use`, limited && `${limited} ${limited === 1 ? 'day' : 'days'} with limits`].filter(Boolean).join(', ') : 'Usable every day'}</span><span>Today</span></div>
      </StackCard>
      <div className="mc-list">
        <TableToolbar aria-label="History"><TableToolbarContent className="mc-toolbar">
          <span className="mc-grow" />
          {Object.entries(KINDS).filter(([id]) => id !== 'printer' || m.slots).map(([id, text]) => <Button key={id} kind="ghost" className="mc-toggle" aria-pressed={kind === text} onClick={() => setKind(kind === text ? 'Everything' : text)}>{text}</Button>)}
          {canSet(m, manager) && <Button onClick={() => setLogging(true)}>Log a repair</Button>}
        </TableToolbarContent></TableToolbar>
        <Log machine={m} rows={rows} />
      </div>
      {logging && <LogDialog machine={m.id} onClose={() => setLogging(false)} />}
    </div>
  );
}

function Label({ machine: m }: { machine: Machine }) {
  const [url, setUrl] = useState('');
  const notify = useNotify();
  const navigate = useNavigate();
  useEffect(() => { void toDataURL(`https://app.makerspace.htugraz.at/m/${m.id}`, { margin: 1, width: 256 }).then(setUrl); }, [m.id]);
  return (
    <div className="mc-label">
      <div className="mc-label__paper">{url && <img src={url} alt="QR code of this machine" />}<div><strong>{m.name}</strong><span>Scan for help, or to report a problem</span></div></div>
      <div className="mc-buttons"><Button size="md" kind="tertiary" renderIcon={Printer} onClick={() => notify({ kind: 'info', title: 'Prints like the spool labels' })}>Print label</Button><Button size="md" kind="ghost" onClick={() => void navigate(`/scan/${m.id}`)}>See what a phone shows</Button></div>
    </div>
  );
}

const FormPart = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => <section><div><h2>{title}</h2>{action}</div><div>{children}</div></section>;
function SettingsTab({ machine: m }: { machine: Machine }) {
  const { edit, machines } = useStore();
  const notify = useNotify();
  const navigate = useNavigate();
  const saved = () => notify({ kind: 'success', title: 'Saved' });
  const printer = Boolean(m.slots);
  return (
    <div className="mc-form">
      <FormPart title={m.place ? 'Place' : 'Machine'}>
        <TextInput id="s-name" labelText="Name" defaultValue={m.name} onBlur={(event) => { if (event.target.value.trim() && event.target.value !== m.name) { edit(m.id, () => ({ name: event.target.value.trim() })); saved(); } }} />
        <Select id="s-group" labelText="Looked after by" helperText="The group gets the problems and the maintenance." value={m.group ?? ''} onChange={(event) => { edit(m.id, () => ({ group: event.target.value || null })); saved(); }}><SelectItem value="" text="Nobody yet" />{GROUPS.map((g) => <SelectItem key={g} value={g} text={g} />)}</Select>
        {!m.place && <>
          <Select id="s-process" labelText="Process" value={m.process} onChange={(event) => { edit(m.id, () => ({ process: event.target.value })); saved(); }}>{[...new Set(machines.filter((x) => !x.place).map((x) => x.process))].map((p) => <SelectItem key={p} value={p} text={p} />)}</Select>
          <Select id="s-device" labelText="Shows its state on the website at" defaultValue={m.device} onChange={saved}><SelectItem value="" text="Not on the website" />{[...new Set(machines.map((x) => x.device).filter(Boolean))].map((d) => <SelectItem key={d} value={d} text={d} />)}</Select>
        </>}
      </FormPart>
      {!m.place && <FormPart title="About the device">
        <TextInput id="s-serial" labelText="Serial number" defaultValue={printer ? '0948AD541200123' : ''} />
        <TextInput id="s-inventory" labelText="Inventory number" />
        <div className="mc-two"><TextInput id="s-bought" labelText="Bought" placeholder="March 2025" /><TextInput id="s-warranty" labelText="Warranty until" placeholder="March 2027" /></div>
      </FormPart>}
      {printer && <FormPart title="Connection" action={<Button kind="ghost" size="sm" onClick={() => notify({ kind: 'info', title: 'The connection test stays as it is' })}>{m.connection ? 'Edit' : 'Connect'}</Button>}>
        {m.connection ? <>
          <dl className="mc-facts"><dt>State</dt><dd className={m.connection === 'offline' ? 'mc-late' : ''}>{m.connection === 'online' ? 'Online, last heard from a moment ago' : 'Offline since 1 Dec, 08:48'}</dd><dt>Connector</dt><dd>Makerspace VM</dd></dl>
          <div className="mc-switches"><Toggle id="t-runs" size="sm" labelText="Record prints by itself" labelA="Off" labelB="On" defaultToggled /><Toggle id="t-rfid" size="sm" labelText="Mount spools with a chip by itself" labelA="Off" labelB="On" defaultToggled /><Toggle id="t-cam" size="sm" labelText="Camera on the screens" labelA="Off" labelB="On" /></div>
        </> : <p className="mc-quiet">Not connected. Prints are entered by hand.</p>}
      </FormPart>}
      {printer && <FormPart title="Spool inputs" action={<Button kind="ghost" size="sm" onClick={() => notify({ kind: 'info', title: 'The editor for inputs stays as it is' })}>Edit</Button>}>
        <dl className="mc-facts"><dt>{m.art === 'prusa' ? 'Holder' : m.id === 'h2d' ? 'AMS 2 Pro' : 'AMS'}</dt><dd>{m.slots!.filter((s) => s.name !== 'HT').length} {m.slots!.length === 1 ? 'slot' : 'slots'}</dd>{m.id === 'h2d' && <><dt>AMS HT</dt><dd>1 slot</dd></>}</dl>
      </FormPart>}
      <FormPart title="Label for the machine"><Label machine={m} /></FormPart>
      <FormPart title={m.retired ? 'Retired' : 'No longer in use'}>
        <p className="mc-quiet">A retired machine takes no jobs. Its jobs and history stay.</p>
        <div className="mc-buttons"><Button kind="tertiary" size="md" onClick={() => { edit(m.id, () => ({ retired: !m.retired, use: 'yes', why: undefined, note: undefined })); saved(); }}>{m.retired ? 'Use again' : 'Retire'}</Button>
        {!m.hours && <Button kind="danger--ghost" size="md" renderIcon={TrashCan} onClick={() => { edit(m.id, () => ({ retired: true })); void navigate('/workshop/machines'); }}>Delete</Button>}</div>
      </FormPart>
    </div>
  );
}

const TABS = { overview: 'Overview', jobs: 'Jobs', maintenance: 'Maintenance', history: 'History', settings: 'Settings' };
export function MachinePage() {
  const { id } = useParams();
  const { machines, manager } = useStore();
  const [params, setParams] = useSearchParams();
  const [reporting, setReporting] = useState(false);
  const [changing, setChanging] = useState(false);
  const go = (t: string) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true });
  const notify = useNotify();
  const m = machines.find((item) => item.id === id);
  if (!m) return <PageShell title="Machine not found" breadcrumbs={[{ label: 'Workshop' }, { label: 'Machines', to: '/workshop/machines' }]}><Button as={Link} to="/workshop/machines">Back to machines</Button></PageShell>;
  const tabs = (Object.keys(TABS) as (keyof typeof TABS)[]).filter((t) => (t !== 'jobs' || !m.place) && (t !== 'settings' || manager));
  const tab = tabs.find((t) => t === params.get('tab')) ?? 'overview';
  return (
    <PageShell key={m.id} title={m.name} width="wide" breadcrumbs={[{ label: 'Workshop' }, { label: 'Machines', to: '/workshop/machines' }, { label: m.name }]}
      actions={!m.place && !m.retired ? <Button renderIcon={Add} disabled={m.use === 'no'} onClick={() => notify({ kind: 'info', title: 'The job form stays as it is' })}>New job</Button> : undefined}
      tabs={<PageSectionTabs label="Machine" selected={tab} sections={tabs.map((t) => ({ id: t, label: TABS[t] }))} onChange={go} />}>
      {tab === 'overview' && <Overview machine={m} onReport={() => setReporting(true)} onStatus={() => setChanging(true)} onTab={go} />}
      {tab === 'jobs' && <div className="mc-list"><Jobs machine={m} count={10} /></div>}
      {tab === 'maintenance' && <Plans machine={m.id} />}
      {tab === 'history' && <History machine={m} />}
      {tab === 'settings' && <SettingsTab machine={m} />}
      {changing && <StatusDialog machine={m} onClose={() => setChanging(false)} />}
      {reporting && <ReportDialog machine={m} onClose={() => setReporting(false)} />}
    </PageShell>
  );
}
