import { useEffect, useState } from 'react';
import { Button, Dropdown, Link as CarbonLink, Select, SelectItem, TextInput, Toggle } from '@carbon/react';
import { Add, Printer, TrashCan } from '@carbon/icons-react';
import { toDataURL } from 'qrcode';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { useNotify } from '../src/app/toasts';
import { PageSectionTabs } from '../src/features/machinelogbook/components/machineParts';
import { Picture } from './art';
import { LogDialog, PlanList } from './Maintenance';
import { WatchButton } from './Machines';
import { byDue, canSet, GROUPS, progressOf, stateOf, type Entry, type Machine } from './model';
import { Bar, Card, Doing, Problems, ReportDialog, StateTag, UseCard } from './parts';
import { Slots } from './Slots';
import { useStore } from './store';

function Overview({ machine: m, onReport }: { machine: Machine; onReport: () => void }) {
  const { plans } = useStore();
  const own = plans.filter((p) => p.machine === m.id).sort(byDue).slice(0, 3);
  const good = m.runs.filter(Boolean).length;
  return (
    <div className="mc-page">
      <div className="mc-stack">
        <Card className="mc-now">
          <Picture art={m.art} progress={m.now?.progress} size={220} />
          <div>
            <h2>{stateOf(m) === 'free' ? (m.place ? 'Usable' : 'Free now') : stateOf(m) === 'limits' ? 'Free, with limits' : stateOf(m) === 'running' ? `${Math.round(m.now!.progress * 100)} %` : stateOf(m) === 'check' ? 'Please check' : m.why === 'maintenance' || m.working ? 'In maintenance' : 'Out of order'}</h2>
            <Doing machine={m} />
            {m.temps && <small className="mc-quiet">{m.temps}</small>}
            {!m.now?.overdue && (m.now || m.use === 'no') && <WatchButton machine={m} />}
            {m.runs.length > 0 && (
              <div className="mc-runs"><span className="mc-quiet">Last ten jobs</span><span className="mc-dots" role="img" aria-label={`${good} of ${m.runs.length} succeeded`}>{m.runs.map((ok, i) => <i key={i} className={ok ? '' : 'bad'} />)}</span><span>{good} good</span></div>
            )}
          </div>
        </Card>
        {m.slots && <Card title="Spools"><Slots machine={m} /></Card>}
        <Card title="Problems" count={m.problems.length || undefined} action={<Button kind="ghost" size="sm" onClick={onReport}>Report a problem</Button>}><Problems machine={m} /></Card>
      </div>
      <div className="mc-stack">
        {!m.retired && <Card><UseCard key={`${m.use}${m.note}`} machine={m} /></Card>}
        {own.length > 0 && (
          <Card title="Next maintenance">
            <ul className="mc-next">{own.map((p) => { const { tone, due, share, detail } = progressOf(p); return <li key={p.id}><span>{p.task}</span><span className={tone === 'late' ? 'mc-late' : 'mc-quiet'}>{due}</span><Bar share={share} tone={tone} label={`${p.task}, ${detail}`} /></li>; })}</ul>
          </Card>
        )}
        <Card title="Who can help">
          {m.helpers.length ? <ul className="mc-people">{m.helpers.map((h) => <li key={h.name}><span>{h.name}</span>{h.here && <span className="mc-here">Here now</span>}</li>)}</ul> : <p className="mc-quiet">Nobody has a training for this yet.</p>}
        </Card>
        {(m.tip || m.links.length > 0) && <Card title="Good to know">{m.tip && <p>{m.tip}</p>}<ul className="mc-links">{m.links.map((l) => <li key={l}><CarbonLink href="#" onClick={(event: React.MouseEvent) => event.preventDefault()}>{l}</CarbonLink></li>)}</ul></Card>}
      </div>
    </div>
  );
}

const KINDS: Record<Entry['kind'], string> = { status: 'Status', problem: 'Problem', maintenance: 'Maintenance', printer: 'Printer' };
const DAYS = 90;
function History({ machine: m }: { machine: Machine }) {
  const { manager } = useStore();
  const [kind, setKind] = useState<string>('Everything');
  const [logging, setLogging] = useState(false);
  const lost = m.off.filter(([, , use]) => use === 'no').reduce((sum, [, days]) => sum + days, 0);
  const limited = m.off.filter(([, , use]) => use === 'limits').reduce((sum, [, days]) => sum + days, 0);
  const rows = m.log.filter((e) => kind === 'Everything' || KINDS[e.kind] === kind);
  return (
    <div className="mc-stack">
      <Card title="Last 90 days">
        <div className="mc-days" role="img" aria-label={`${lost} days out of use, ${limited} days with limits`}>{m.off.map(([ago, days, use]) => <i key={ago} className={use} style={{ insetInlineEnd: `${(Math.max(0, ago - days + 1) / DAYS) * 100}%`, inlineSize: `${(days / DAYS) * 100}%` }} />)}</div>
        <div className="mc-between mc-quiet"><span>26 Sep</span><span>{lost || limited ? [lost && `${lost} ${lost === 1 ? 'day' : 'days'} out of use`, limited && `${limited} ${limited === 1 ? 'day' : 'days'} with limits`].filter(Boolean).join(', ') : 'Usable every day'}</span><span>Today</span></div>
      </Card>
      <Card title="What happened" action={<div className="mc-buttons"><Dropdown id="kind" size="sm" className="mc-kind" titleText="Show" hideLabel label="Show" items={['Everything', ...Object.values(KINDS)]} selectedItem={kind} onChange={({ selectedItem }) => setKind(selectedItem ?? 'Everything')} />{canSet(m, manager) && <Button size="sm" kind="ghost" onClick={() => setLogging(true)}>Log a repair</Button>}</div>}>
        {rows.length ? <ol className="mc-log">{rows.map((e) => <li key={e.id}><time>{e.at}</time><span className={`mc-kindmark mc-kindmark--${e.kind}`}>{KINDS[e.kind]}</span><span>{e.text}{e.by && <small> {e.by}</small>}</span></li>)}</ol> : <p className="mc-quiet">Nothing yet.</p>}
      </Card>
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

function SettingsTab({ machine: m }: { machine: Machine }) {
  const { edit, machines } = useStore();
  const notify = useNotify();
  const navigate = useNavigate();
  const saved = () => notify({ kind: 'success', title: 'Saved' });
  const printer = Boolean(m.slots);
  return (
    <div className="mc-settings">
      <Card title={m.place ? 'Place' : 'Machine'}>
        <TextInput id="s-name" labelText="Name" defaultValue={m.name} onBlur={(event) => { if (event.target.value.trim() && event.target.value !== m.name) { edit(m.id, () => ({ name: event.target.value.trim() })); saved(); } }} />
        <Select id="s-group" labelText="Looked after by" helperText="The group gets the problems and the maintenance." value={m.group ?? ''} onChange={(event) => { edit(m.id, () => ({ group: event.target.value || null })); saved(); }}><SelectItem value="" text="Nobody yet" />{GROUPS.map((g) => <SelectItem key={g} value={g} text={g} />)}</Select>
        {!m.place && <>
          <Select id="s-process" labelText="Process" value={m.process} onChange={(event) => { edit(m.id, () => ({ process: event.target.value })); saved(); }}>{[...new Set(machines.filter((x) => !x.place).map((x) => x.process))].map((p) => <SelectItem key={p} value={p} text={p} />)}</Select>
          <Select id="s-device" labelText="Shows its state on the website at" defaultValue={m.device} onChange={saved}><SelectItem value="" text="Not on the website" />{[...new Set(machines.map((x) => x.device).filter(Boolean))].map((d) => <SelectItem key={d} value={d} text={d} />)}</Select>
        </>}
      </Card>
      {!m.place && <Card title="About the device">
        <TextInput id="s-serial" labelText="Serial number" defaultValue={printer ? '0948AD541200123' : ''} />
        <TextInput id="s-inventory" labelText="Inventory number" />
        <div className="mc-two"><TextInput id="s-bought" labelText="Bought" placeholder="March 2025" /><TextInput id="s-warranty" labelText="Warranty until" placeholder="March 2027" /></div>
      </Card>}
      {printer && <Card title="Connection" action={<Button kind="ghost" size="sm" onClick={() => notify({ kind: 'info', title: 'The connection test stays as it is' })}>{m.connection ? 'Edit' : 'Connect'}</Button>}>
        {m.connection ? <>
          <dl className="mc-facts"><dt>State</dt><dd className={m.connection === 'offline' ? 'mc-late' : ''}>{m.connection === 'online' ? 'Online, last heard from a moment ago' : 'Offline since 1 Dec, 08:48'}</dd><dt>Connector</dt><dd>Makerspace VM</dd></dl>
          <div className="mc-switches"><Toggle id="t-runs" size="sm" labelText="Record prints by itself" labelA="Off" labelB="On" defaultToggled /><Toggle id="t-rfid" size="sm" labelText="Mount spools with a chip by itself" labelA="Off" labelB="On" defaultToggled /><Toggle id="t-cam" size="sm" labelText="Camera on the screens" labelA="Off" labelB="On" /></div>
        </> : <p className="mc-quiet">Not connected. Prints are entered by hand.</p>}
      </Card>}
      {printer && <Card title="Spool inputs" action={<Button kind="ghost" size="sm" onClick={() => notify({ kind: 'info', title: 'The editor for inputs stays as it is' })}>Edit</Button>}>
        <dl className="mc-facts"><dt>{m.art === 'prusa' ? 'Holder' : m.id === 'h2d' ? 'AMS 2 Pro' : 'AMS'}</dt><dd>{m.slots!.filter((s) => s.name !== 'HT').length} {m.slots!.length === 1 ? 'slot' : 'slots'}</dd>{m.id === 'h2d' && <><dt>AMS HT</dt><dd>1 slot</dd></>}</dl>
      </Card>}
      <Card title="Label for the machine"><Label machine={m} /></Card>
      <Card title={m.retired ? 'Retired' : 'No longer in use'}>
        <p className="mc-quiet">A retired machine takes no jobs. Its jobs and history stay.</p>
        <div className="mc-buttons"><Button kind="tertiary" size="md" onClick={() => { edit(m.id, () => ({ retired: !m.retired, use: 'yes', why: undefined, note: undefined })); saved(); }}>{m.retired ? 'Use again' : 'Retire'}</Button>
        {!m.hours && <Button kind="danger--ghost" size="md" renderIcon={TrashCan} onClick={() => { edit(m.id, () => ({ retired: true })); void navigate('/workshop/machines'); }}>Delete</Button>}</div>
      </Card>
    </div>
  );
}

const TABS = { overview: 'Overview', jobs: 'Jobs', maintenance: 'Maintenance', history: 'History', settings: 'Settings' };
export function MachinePage() {
  const { id } = useParams();
  const { machines, manager } = useStore();
  const [params, setParams] = useSearchParams();
  const [reporting, setReporting] = useState(false);
  const notify = useNotify();
  const m = machines.find((item) => item.id === id);
  if (!m) return <PageShell title="Machine not found" breadcrumbs={[{ label: 'Workshop' }, { label: 'Machines', to: '/workshop/machines' }]}><Button as={Link} to="/workshop/machines">Back to machines</Button></PageShell>;
  const tabs = (Object.keys(TABS) as (keyof typeof TABS)[]).filter((t) => (t !== 'jobs' || !m.place) && (t !== 'settings' || manager));
  const tab = tabs.find((t) => t === params.get('tab')) ?? 'overview';
  return (
    <PageShell key={m.id} title={m.name} titleAdornment={<StateTag machine={m} />} width="wide" breadcrumbs={[{ label: 'Workshop' }, { label: 'Machines', to: '/workshop/machines' }, { label: m.name }]}
      actions={<><Button kind="tertiary" onClick={() => setReporting(true)}>Report a problem</Button>{!m.place && !m.retired && <Button renderIcon={Add} disabled={m.use === 'no'} onClick={() => notify({ kind: 'info', title: 'The job form stays as it is' })}>New job</Button>}</>}
      tabs={<PageSectionTabs label="Machine" selected={tab} sections={tabs.map((t) => ({ id: t, label: TABS[t] }))} onChange={(t) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true })} />}>
      {tab === 'overview' && <Overview machine={m} onReport={() => setReporting(true)} />}
      {tab === 'jobs' && <Card><p>The jobs table stays as it is today, filtered to this machine.</p></Card>}
      {tab === 'maintenance' && <PlanList machine={m.id} />}
      {tab === 'history' && <History machine={m} />}
      {tab === 'settings' && <SettingsTab machine={m} />}
      {reporting && <ReportDialog machine={m} onClose={() => setReporting(false)} />}
    </PageShell>
  );
}
