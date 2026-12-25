import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Button, Select, SelectItem, Stack, TextInput, Toggle } from '@carbon/react';
import { Printer, TrashCan } from '@carbon/icons-react';
import { toDataURL } from 'qrcode';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { StackCard } from '../src/app/components/CardList';
import { useNotify } from '../src/app/toasts';
import { PageSectionTabs } from '../src/features/machinelogbook/components/machineParts';
import { Picture } from './art';
import { Dialog } from './Dialog';
import { Plans } from './Maintenance';
import { canSet, GROUPS, type Machine } from './model';
import { Now, ReportDialog, StatusButton, StatusDialog, ToDo } from './parts';
import { Runs } from './Runs';
import { Slots } from './Slots';
import { useStore } from './store';

/** Now and then somebody types in what the counter of the machine says; from there the app goes on counting. */
function HoursDialog({ machine: m, onClose }: { machine: Machine; onClose: () => void }) {
  const { readHours } = useStore();
  const notify = useNotify();
  const [value, setValue] = useState('');
  const hours = Math.round(Number(value.replace(',', '.')));
  const valid = value.trim() !== '' && Number.isFinite(hours) && hours >= 0;
  const missed = hours - (m.hours ?? 0);
  return (
    <Dialog open size="sm" modalLabel={m.name} modalHeading="Update the hours" primaryButtonText="Save" secondaryButtonText="Cancel" primaryButtonDisabled={!valid} onRequestClose={onClose} onRequestSubmit={() => {
      readHours(m.id, hours);
      notify({ kind: 'success', title: 'Hours updated', subtitle: `${m.name}: ${hours} h` });
      onClose();
    }}>
      <Stack gap={5}>
        <TextInput id="hours" data-modal-primary-focus inputMode="decimal" labelText="Hours the machine shows now" helperText={`The app says ${m.hours ?? 0} h. From now on it adds the runs to your number.`} value={value} onChange={(event) => setValue(event.target.value)} />
        {valid && missed !== 0 && <p className="mc-quiet">{Math.abs(missed)} h {missed > 0 ? 'more than the app counted. They also count towards the next maintenance.' : 'less than the app counted. The next maintenance moves back by that much.'}</p>}
      </Stack>
    </Dialog>
  );
}

/** In this order: what is it doing, what is in it, what has to be done. */
function Overview({ machine: m, onReport }: { machine: Machine; onReport: () => void }) {
  const { manager } = useStore();
  const [reading, setReading] = useState(false);
  const facts = ([['Printer', m.connection && (m.connection === 'online' ? 'Online' : 'Offline since 1 Dec')], ['Temperature', m.temps]] as const).filter(([, value]) => value);
  return (
    <div className="mc-page">
      <section className="mc-band" aria-label="Status">
        <Picture art={m.art} size={96} />
        <Now machine={m} large />
        {!m.place && <div className="mc-band__side"><dl className="mc-facts">
          <dt>Hours</dt>
          <dd>
            {m.hours ? `${m.hours} h` : 'Not known'}{canSet(m, manager) && <button type="button" className="mc-textlink" onClick={() => setReading(true)}>Update</button>}
            <small>{m.read ? `${m.read.hours} h read off ${m.read.at === 'today' ? 'today' : `on ${m.read.at}`}${m.hours! > m.read.hours ? `, ${m.hours! - m.read.hours} h from runs since` : ''}` : m.hours ? 'Only from runs in the app' : ''}</small>
          </dd>
          {facts.map(([label, value]) => <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}</dl></div>}
      </section>
      {m.slots && <StackCard title="Filament" className="mc-flush"><Slots machine={m} /></StackCard>}
      <StackCard title="To do" className={m.slots ? 'mc-first' : 'mc-full'} action={<Button kind="ghost" size="sm" onClick={onReport}>Report a problem</Button>}><ToDo machine={m} /></StackCard>
      {reading && <HoursDialog machine={m} onClose={() => setReading(false)} />}
    </div>
  );
}

const DAYS = 90;
/** On which of the last days it could not be used, or only with limits */
function Availability({ machine: m }: { machine: Machine }) {
  const lost = m.off.filter(([, , use]) => use === 'no').reduce((sum, [, days]) => sum + days, 0);
  const limited = m.off.filter(([, , use]) => use === 'limits').reduce((sum, [, days]) => sum + days, 0);
  return (
    <StackCard title="Last 90 days">
      <div className="mc-days" role="img" aria-label={`${lost} days out of use, ${limited} days with limits`}>{m.off.map(([ago, days, use]) => <i key={ago} className={use} style={{ insetInlineEnd: `${(Math.max(0, ago - days + 1) / DAYS) * 100}%`, inlineSize: `${(days / DAYS) * 100}%` }} />)}</div>
      <div className="mc-between mc-quiet"><span>26 Sep</span><span>{lost || limited ? [lost && `${lost} ${lost === 1 ? 'day' : 'days'} out of use`, limited && `${limited} ${limited === 1 ? 'day' : 'days'} with limits`].filter(Boolean).join(', ') : 'Usable every day'}</span><span>Today</span></div>
    </StackCard>
  );
}

/** The sign on the machine, as it comes out of the label printer */
function Label({ machine: m }: { machine: Machine }) {
  const [url, setUrl] = useState('');
  const notify = useNotify();
  useEffect(() => { void toDataURL(`https://app.makerspace.htugraz.at/workshop/machines/${m.id}`, { margin: 0, width: 256 }).then(setUrl); }, [m.id]);
  return (
    <StackCard title="Label">
      <div className="mc-label">
        <div className="mc-label__paper">{url && <img src={url} alt="QR code of this machine" />}<div><strong>{m.name}</strong><span>Scan to see its status or report a problem</span></div></div>
        <p className="mc-quiet">The code opens the Overview of this machine. Who is not signed in signs in first.</p>
        <Button size="md" kind="tertiary" renderIcon={Printer} onClick={() => notify({ kind: 'info', title: 'Prints like the spool labels' })}>Print label</Button>
      </div>
    </StackCard>
  );
}

const SetRow = ({ id, title, text, late, children }: { id?: string; title: string; text: string; late?: boolean; children: ReactNode }) => <li><span><strong id={id}>{title}</strong><small className={late ? 'mc-late' : undefined}>{text}</small></span>{children}</li>;
/** What the printer is connected to and does by itself; every row takes effect at once */
function PrinterCard({ machine: m }: { machine: Machine }) {
  const notify = useNotify();
  const same = (title: string) => () => notify({ kind: 'info', title });
  const count = m.slots!.filter((s) => s.name !== 'HT').length;
  const inputs = `${m.art === 'prusa' ? 'Holder' : m.id === 'h2d' ? 'AMS 2 Pro' : 'AMS'} with ${count} ${count === 1 ? 'slot' : 'slots'}${m.id === 'h2d' ? ', AMS HT with 1 slot' : ''}`;
  const toggle = (id: string, title: string, text: string, on?: boolean) => <SetRow id={`${id}-title`} title={title} text={text}><Toggle id={id} size="sm" aria-labelledby={`${id}-title`} labelA="Off" labelB="On" defaultToggled={on} /></SetRow>;
  return (
    <StackCard title="Printer">
      <ul className="mc-setrows">
        <SetRow title="Connection" late={m.connection === 'offline'} text={m.connection === 'online' ? 'Online through “Makerspace VM”' : m.connection ? 'Offline since 1 Dec, 08:48' : 'Not connected, prints are entered by hand'}><Button kind="ghost" size="sm" onClick={same('The connection test stays as it is')}>{m.connection ? 'Edit' : 'Connect'}</Button></SetRow>
        <SetRow title="Spool inputs" text={inputs}><Button kind="ghost" size="sm" onClick={same('The editor for inputs stays as it is')}>Edit</Button></SetRow>
        {m.connection && <>
          {toggle('t-runs', 'Record prints', 'Every print becomes a run by itself', true)}
          {toggle('t-rfid', 'Mount spools by their tag', 'A known spool is mounted as soon as the printer reads it', true)}
          {toggle('t-cam', 'Camera on the screens', 'Screens in the makerspace may show its picture')}
        </>}
      </ul>
    </StackCard>
  );
}

type Draft = { name: string; group: string; process: string; device: string; serial: string; inventory: string; bought: string; warranty: string };
/** In cards like the overview: what it is, what the printer does, and beside them the label and taking it out of use. */
function SettingsTab({ machine: m }: { machine: Machine }) {
  const { edit, machines } = useStore();
  const notify = useNotify();
  const navigate = useNavigate();
  const [saved, setSaved] = useState<Draft>({ name: m.name, group: m.group ?? '', process: m.process, device: m.device, serial: m.slots ? '0948AD541200123' : '', inventory: '', bought: 'March 2025', warranty: 'March 2027' });
  const [draft, setDraft] = useState(saved);
  const changed = (Object.keys(saved) as (keyof Draft)[]).some((key) => saved[key] !== draft[key]);
  const text = (key: keyof Draft, label: string) => <TextInput id={`s-${key}`} labelText={label} value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />;
  const choice = (key: keyof Draft, label: string, none: string | null, options: string[]) => (
    <Select id={`s-${key}`} labelText={label} value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}>{none && <SelectItem value="" text={none} />}{options.map((o) => <SelectItem key={o} value={o} text={o} />)}</Select>
  );
  const save = () => {
    edit(m.id, () => ({ name: draft.name.trim(), group: draft.group || null, process: draft.process, device: draft.device }));
    setSaved(draft);
    notify({ kind: 'success', title: 'Saved' });
  };
  return (
    <div className="mc-page mc-page--settings">
      <div className="mc-main">
        <StackCard title={m.place ? 'Place' : 'Machine'}>
          <div className="mc-two mc-fields">
            {text('name', 'Name')}
            {choice('group', 'Working group', 'Nobody yet', GROUPS)}
            {!m.place && <>
              {choice('process', 'Process', null, [...new Set(machines.filter((x) => !x.place).map((x) => x.process))])}
              {choice('device', 'Device on the website', 'Not on the website', [...new Set(machines.map((x) => x.device).filter(Boolean))])}
              {text('serial', 'Serial number')}
              {text('inventory', 'Inventory number')}
              {text('bought', 'Bought')}
              {text('warranty', 'Warranty until')}
            </>}
          </div>
          {changed && <div className="mc-buttons mc-save"><Button size="md" disabled={!draft.name.trim()} onClick={save}>Save</Button><Button size="md" kind="ghost" onClick={() => setDraft(saved)}>Discard</Button></div>}
        </StackCard>
        {m.slots && <PrinterCard machine={m} />}
      </div>
      <div className="mc-main">
        <Label machine={m} />
        <StackCard title={m.retired ? 'Retired' : 'Out of service'}>
          <p className="mc-quiet">{m.retired ? 'It takes no jobs and is hidden in the list.' : 'A retired machine takes no jobs and leaves the list. Its runs and history stay.'}</p>
          <div className="mc-buttons mc-gap"><Button kind="tertiary" size="md" onClick={() => { edit(m.id, () => ({ retired: !m.retired, use: 'yes', why: undefined, note: undefined })); notify({ kind: 'success', title: m.retired ? 'In use again' : 'Retired' }); }}>{m.retired ? 'Use again' : 'Retire'}</Button>
          {!m.hours && <Button kind="danger--ghost" size="md" renderIcon={TrashCan} onClick={() => { edit(m.id, () => ({ retired: true })); void navigate('/workshop/machines'); }}>Delete</Button>}</div>
        </StackCard>
      </div>
    </div>
  );
}

const TABS = { overview: 'Overview', runs: 'Runs', maintenance: 'Maintenance', settings: 'Settings' };
export function MachinePage() {
  const { id } = useParams();
  const { machines, manager } = useStore();
  const [params, setParams] = useSearchParams();
  const [reporting, setReporting] = useState(false);
  const [changing, setChanging] = useState(false);
  const go = (t: string) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true });
  const m = machines.find((item) => item.id === id);
  if (!m) return <PageShell title="Machine not found" breadcrumbs={[{ label: 'Workshop' }, { label: 'Machines', to: '/workshop/machines' }]}><Button as={Link} to="/workshop/machines">Back to machines</Button></PageShell>;
  const tabs = (Object.keys(TABS) as (keyof typeof TABS)[]).filter((t) => (t !== 'runs' || !m.place) && (t !== 'settings' || manager));
  const tab = tabs.find((t) => t === params.get('tab')) ?? 'overview';
  return (
    <PageShell key={m.id} title={m.name} width="wide" breadcrumbs={[{ label: 'Workshop' }, { label: 'Machines', to: '/workshop/machines' }, { label: m.name }]}
      actions={<StatusButton main machine={m} onClick={() => setChanging(true)} />}
      tabs={<PageSectionTabs label="Machine" selected={tab} sections={tabs.map((t) => ({ id: t, label: TABS[t] }))} onChange={go} />}>
      {tab === 'overview' && <Overview machine={m} onReport={() => setReporting(true)} />}
      {tab === 'runs' && <Runs machine={m} />}
      {tab === 'maintenance' && <div className="mc-main"><Availability machine={m} /><Plans machine={m.id} /></div>}
      {tab === 'settings' && <SettingsTab machine={m} />}
      {changing && <StatusDialog machine={m} onClose={() => setChanging(false)} />}
      {reporting && <ReportDialog machine={m} onClose={() => setReporting(false)} />}
    </PageShell>
  );
}
