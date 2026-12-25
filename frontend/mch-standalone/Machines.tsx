import { useState } from 'react';
import { Button, Dropdown, IconButton, Modal, Stack, TableToolbar, TableToolbarContent, TableToolbarSearch, Select, SelectItem, TextInput } from '@carbon/react';
import { Add, ArrowRight, ChevronDown, ChevronRight, Close, Notification, Tools, Warning } from '@carbon/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { DetailPanel, DetailPanelSection } from '../src/app/components/DetailPanel';
import { ListWithPanel, useListPanelLayout } from '../src/app/components/ListWithPanel';
import { useNotify } from '../src/app/toasts';
import { PageSectionTabs } from '../src/features/machinelogbook/components/machineParts';
import { Picture } from './art';
import { PlanList } from './Maintenance';
import { byDue, GROUPS, progressOf, stateOf, type Machine, type State } from './model';
import { Doing, Problems, ReportDialog, StateTag, UseCard } from './parts';
import { useStore } from './store';
import { Slots } from './Slots';

const SECTIONS: { title: string; states: State[] }[] = [
  { title: 'Please check', states: ['check'] },
  { title: 'Out of use', states: ['broken', 'maintenance'] },
  { title: 'Running', states: ['running'] },
  { title: 'Free', states: ['free', 'limits'] },
  { title: 'Retired', states: ['retired'] },
];

export function WatchButton({ machine, size }: { machine: Machine; size?: 'sm' | 'md' }) {
  const { watching, set } = useStore();
  const notify = useNotify();
  const on = watching.includes(machine.id);
  return (
    <Button kind="ghost" size={size} renderIcon={Notification} aria-pressed={on} className="mc-toggle" onClick={() => {
      set((now) => ({ watching: on ? now.watching.filter((id) => id !== machine.id) : [...now.watching, machine.id] }));
      if (!on) notify({ kind: 'success', title: `You get a message when ${machine.name} is free` });
    }}>{on ? 'You will be told' : 'Tell me when it is free'}</Button>
  );
}

function Panel({ machine: m, onClose, onReport }: { machine: Machine; onClose: () => void; onReport: () => void }) {
  const { plans } = useStore();
  const navigate = useNavigate();
  const notify = useNotify();
  const next = plans.filter((p) => p.machine === m.id).sort(byDue)[0];
  return (
    <DetailPanel className="mc-panel">
      <header className="mc-panel__head">
        <Picture art={m.art} progress={m.now?.progress} size={88} />
        <div><h2>{m.name}</h2><p className="mc-quiet">{m.process}{m.group ? ` · ${m.group}` : ''}</p><StateTag machine={m} size="sm" /></div>
        <IconButton kind="ghost" size="sm" label="Close" align="left" onClick={onClose}><Close /></IconButton>
      </header>
      <div className="mc-buttons">
        <Button size="md" renderIcon={ArrowRight} onClick={() => void navigate(`/workshop/machines/${m.id}`)}>Open</Button>
        {!m.place && !m.retired && m.use !== 'no' && <Button size="md" kind="tertiary" onClick={() => notify({ kind: 'info', title: 'The job form stays as it is' })}>New job</Button>}
      </div>
      {!m.retired && <UseCard key={`${m.id}${m.use}${m.note}`} machine={m} />}
      {m.now && !m.now.overdue && m.use !== 'no' && <DetailPanelSection title="Now"><Doing machine={m} /><WatchButton machine={m} size="sm" /></DetailPanelSection>}
      {!m.retired && <DetailPanelSection title="Problems" action={<Button kind="ghost" size="sm" onClick={onReport}>Report</Button>}><Problems machine={m} /></DetailPanelSection>}
      {m.slots && <DetailPanelSection title="Spools"><Slots machine={m} /></DetailPanelSection>}
      {next && <DetailPanelSection title="Next maintenance"><p className="mc-between"><span>{next.task}</span><span className={progressOf(next).tone === 'late' ? 'mc-late' : 'mc-quiet'}>{progressOf(next).due}</span></p></DetailPanelSection>}
    </DetailPanel>
  );
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const { machines, set } = useStore();
  const notify = useNotify();
  const [name, setName] = useState('');
  const [kind, setKind] = useState('FDM 3D printer');
  const [group, setGroup] = useState(GROUPS[0]);
  const art = machines.find((m) => m.process === kind)?.art ?? 'bench';
  return (
    <Modal open size="sm" modalHeading="Add a machine or place" primaryButtonText="Add" secondaryButtonText="Cancel" primaryButtonDisabled={!name.trim()} onRequestClose={onClose} onRequestSubmit={() => {
      set((now) => ({ machines: [...now.machines, { id: `m${now.machines.length}`, name: name.trim(), place: kind === 'Place', art, process: kind, group, use: 'yes', idle: 'No jobs yet', problems: [], runs: [], hours: 0, off: [], helpers: [], links: [], log: [], device: '' }] }));
      notify({ kind: 'success', title: 'Added', subtitle: 'Everything else is on its page under Settings' });
      onClose();
    }}>
      <Stack gap={6}>
        <TextInput id="a-name" labelText="Name" value={name} onChange={(event) => setName(event.target.value)} data-modal-primary-focus />
        <Select id="a-kind" labelText="What is it?" value={kind} onChange={(event) => setKind(event.target.value)}>{[...new Set(machines.map((m) => m.process))].map((p) => <SelectItem key={p} value={p} text={p} />)}</Select>
        <Select id="a-group" labelText="Looked after by" value={group} onChange={(event) => setGroup(event.target.value)}>{GROUPS.map((g) => <SelectItem key={g} value={g} text={g} />)}</Select>
      </Stack>
    </Modal>
  );
}

function List() {
  const { machines, plans, manager } = useStore();
  const [params, setParams] = useSearchParams();
  const fits = useListPanelLayout();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [report, setReport] = useState<{ machine?: Machine } | null>(null);
  const [adding, setAdding] = useState(false);
  const [retired, setRetired] = useState(false);
  const group = params.get('group') ?? 'All groups';
  const patch = (key: string, value: string | null) => setParams((now) => { const nextParams = new URLSearchParams(now); if (value) nextParams.set(key, value); else nextParams.delete(key); return nextParams; }, { replace: true });
  const selected = machines.find((m) => m.id === params.get('machine'));
  const shown = machines.filter((m) => (group === 'All groups' || m.group === group) && `${m.name} ${m.process} ${m.group ?? ''} ${m.note ?? ''} ${m.now?.job ?? ''}`.toLowerCase().includes(query.toLowerCase()));
  const open = (m: Machine) => (fits ? patch('machine', selected?.id === m.id ? null : m.id) : void navigate(`/workshop/machines/${m.id}`));
  const list = (
    <div className="mc-list">
      <TableToolbar aria-label="Machines">
        <TableToolbarContent className="mc-toolbar">
          <TableToolbarSearch persistent placeholder="Search" onChange={(event) => setQuery(typeof event === 'string' ? event : event.target.value)} />
          <Dropdown id="group" className="mc-group" label="Group" titleText="Group" hideLabel size="lg" items={['All groups', ...GROUPS]} selectedItem={group} onChange={({ selectedItem }) => patch('group', selectedItem === 'All groups' ? null : selectedItem)} />
          {manager && <Button kind="ghost" renderIcon={Add} onClick={() => setAdding(true)}>Add</Button>}
          <Button renderIcon={Warning} onClick={() => setReport({})}>Report a problem</Button>
        </TableToolbarContent>
      </TableToolbar>
      {shown.length === 0 && <p className="mc-empty">Nothing found.</p>}
      {SECTIONS.map(({ title, states }) => {
        const items = shown.filter((m) => states.includes(stateOf(m)));
        if (!items.length) return null;
        const folded = title === 'Retired' && !retired;
        return (
          <section key={title}>
            <h2 className="mc-list__head">{title === 'Retired' ? <button type="button" aria-expanded={retired} onClick={() => setRetired(!retired)}>{retired ? <ChevronDown /> : <ChevronRight />}{title} <span>{items.length}</span></button> : <>{title} <span>{items.length}</span></>}</h2>
            {!folded && (
              <ul>
                {items.map((m) => {
                  const due = plans.filter((p) => p.machine === m.id && progressOf(p).tone === 'late').length;
                  return (
                    <li key={m.id} className={`mc-row mc-row--${stateOf(m)}${selected?.id === m.id ? ' is-selected' : ''}`} onClick={() => open(m)}>
                      <Picture art={m.art} progress={m.now?.progress} size={56} />
                      <div className="mc-row__name"><button type="button" onClick={(event) => { event.stopPropagation(); open(m); }} aria-expanded={fits ? selected?.id === m.id : undefined}>{m.name}</button><small>{m.place ? 'Place' : m.process}</small></div>
                      <div className="mc-row__doing"><Doing machine={m} /></div>
                      <div className="mc-row__flags">
                        {m.problems.length > 0 && <span title="Open problems"><Warning />{m.problems.length} {m.problems.length === 1 ? 'problem' : 'problems'}</span>}
                        {due > 0 && <span title="Maintenance is due"><Tools />Maintenance due</span>}
                      </div>
                      <div className="mc-row__state"><StateTag machine={m} size="sm" /></div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
  return (
    <>
      {selected ? <ListWithPanel panelLabel="Machine details" panel={<Panel key={selected.id} machine={selected} onClose={() => patch('machine', null)} onReport={() => setReport({ machine: selected })} />}>{list}</ListWithPanel> : list}
      {report && <ReportDialog machine={report.machine} onClose={() => setReport(null)} />}
      {adding && <AddDialog onClose={() => setAdding(false)} />}
    </>
  );
}

export function MachinesPage() {
  const [params, setParams] = useSearchParams();
  const { plans } = useStore();
  const tab = params.get('tab') === 'maintenance' ? 'maintenance' : 'machines';
  const due = plans.filter((p) => progressOf(p).tone !== 'ok').length;
  return (
    <PageShell title="Machines" width="wide" breadcrumbs={[{ label: 'Workshop' }, { label: 'Machines' }]}
      tabs={<PageSectionTabs label="Machines" selected={tab} sections={[{ id: 'machines', label: 'Machines' }, { id: 'maintenance', label: `Maintenance (${due})` }]} onChange={(id) => setParams(id === 'maintenance' ? { tab: id } : {}, { replace: true })} />}>
      {tab === 'machines' ? <List /> : <PlanList />}
    </PageShell>
  );
}
