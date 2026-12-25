import { useState } from 'react';
import { Button, Select, SelectItem, Stack, TableToolbar, TableToolbarContent, TableToolbarSearch, TextInput } from '@carbon/react';
import { Add, ArrowRight, Notification, Tools, WarningAlt } from '@carbon/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { DetailPanel, DetailPanelSection } from '../src/app/components/DetailPanel';
import { ListWithPanel, useListPanelLayout } from '../src/app/components/ListWithPanel';
import { useNotify } from '../src/app/toasts';
import { Dialog } from './Dialog';
import { PageSectionTabs } from '../src/features/machinelogbook/components/machineParts';
import { Picture } from './art';
import { Plans } from './Maintenance';
import { GROUPS, progressOf, stateOf, type Machine } from './model';
import { Bar, Now, reason, ReportDialog, Rows, Status, StatusButton, StatusDialog, ToDo, Two } from './parts';
import { useStore } from './store';
import { Slots } from './Slots';

export function WatchButton({ machine, size = 'md' }: { machine: Machine; size?: 'sm' | 'md' }) {
  const { watching, set } = useStore();
  const notify = useNotify();
  const on = watching.includes(machine.id);
  if (machine.retired || ['free', 'limits', 'check'].includes(stateOf(machine))) return null;
  return (
    <Button kind="ghost" size={size} renderIcon={Notification} aria-pressed={on} className="mc-toggle" onClick={() => {
      set((now) => ({ watching: on ? now.watching.filter((id) => id !== machine.id) : [...now.watching, machine.id] }));
      if (!on) notify({ kind: 'success', title: `You get a message when ${machine.name} is free` });
    }}>{on ? 'You will be told' : 'Tell me when it is free'}</Button>
  );
}

/** Always beside the list, in the order of the machine page: status, what to do, filament */
function Panel({ machine: m }: { machine: Machine }) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'status' | 'report' | null>(null);
  return (
    <DetailPanel className="mc-panel">
      <header className="mc-panel__head"><Picture art={m.art} size={48} /><div><h2 title={m.name}>{m.name}</h2><p>{[!m.place && m.process, m.group].filter(Boolean).join(', ') || 'Management'}</p></div></header>
      <Now machine={m} />
      <div className="mc-buttons mc-buttons--two">
        <Button size="md" renderIcon={ArrowRight} onClick={() => void navigate(`/workshop/machines/${m.id}`)}>Open</Button>
        <StatusButton machine={m} onClick={() => setDialog('status')} />
      </div>
      {!m.retired && <DetailPanelSection title="To do" action={<Button kind="ghost" size="sm" onClick={() => setDialog('report')}>Report a problem</Button>}><ToDo machine={m} /></DetailPanelSection>}
      {m.slots && <DetailPanelSection title="Filament"><Slots machine={m} short /></DetailPanelSection>}
      {dialog === 'status' && <StatusDialog machine={m} onClose={() => setDialog(null)} />}
      {dialog === 'report' && <ReportDialog machine={m} onClose={() => setDialog(null)} />}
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
    <Dialog open size="sm" modalHeading="Add a machine or place" primaryButtonText="Add" secondaryButtonText="Cancel" primaryButtonDisabled={!name.trim()} onRequestClose={onClose} onRequestSubmit={() => {
      set((now) => ({ machines: [...now.machines, { id: `m${now.machines.length}`, name: name.trim(), place: kind === 'Place', art, process: kind, group, use: 'yes', idle: 'No jobs yet', problems: [], runs: [], hours: 0, off: [], helpers: [], links: [], log: [], device: '' }] }));
      notify({ kind: 'success', title: 'Added', subtitle: 'Everything else is on its page under Settings' });
      onClose();
    }}>
      <Stack gap={6}>
        <TextInput id="a-name" labelText="Name" value={name} onChange={(event) => setName(event.target.value)} data-modal-primary-focus />
        <Select id="a-kind" labelText="What is it?" value={kind} onChange={(event) => setKind(event.target.value)}>{[...new Set(machines.map((m) => m.process))].map((p) => <SelectItem key={p} value={p} text={p} />)}</Select>
        <Select id="a-group" labelText="Looked after by" value={group} onChange={(event) => setGroup(event.target.value)}>{GROUPS.map((g) => <SelectItem key={g} value={g} text={g} />)}</Select>
      </Stack>
    </Dialog>
  );
}

type Filter = 'free' | 'todo' | 'retired' | null;
function List() {
  const { machines, plans, manager } = useStore();
  const [params, setParams] = useSearchParams();
  const fits = useListPanelLayout();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>(null);
  const [adding, setAdding] = useState(false);
  const due = (m: Machine) => plans.filter((p) => p.machine === m.id && progressOf(p).tone === 'late').length;
  const todo = (m: Machine) => m.use !== 'yes' || stateOf(m) === 'check' || m.problems.length + due(m) > 0;
  const shown = machines.filter((m) => (filter === 'retired') === Boolean(m.retired) && (filter !== 'free' || ['free', 'limits'].includes(stateOf(m))) && (filter !== 'todo' || todo(m)) && `${m.name} ${m.process} ${m.group ?? ''} ${m.note ?? ''} ${m.now?.job ?? ''}`.toLowerCase().includes(query.toLowerCase()));
  // The groups keep their order and the machines theirs, whatever their status is: a machine is always in the same place.
  const groups = [...GROUPS, null].map((group) => ({ title: group ?? 'Without a group', rows: shown.filter((m) => m.group === group) }));
  const first = groups.flatMap((g) => g.rows)[0];
  const selected = shown.find((m) => m.id === params.get('machine')) ?? first;
  const open = (m: Machine) => (fits ? setParams({ machine: m.id }, { replace: true }) : void navigate(`/workshop/machines/${m.id}`));
  const toggle = (value: Filter, text: string) => <Button kind="ghost" className="mc-toggle" aria-pressed={filter === value} onClick={() => setFilter(filter === value ? null : value)}>{text}</Button>;
  return (
    <ListWithPanel panelLabel="Machine details" panel={selected ? <Panel key={selected.id} machine={selected} /> : null}>
      <div className="mc-list">
        <TableToolbar aria-label="Machines">
          <TableToolbarContent className="mc-toolbar">
            <TableToolbarSearch persistent placeholder="Search" onChange={(event) => setQuery(typeof event === 'string' ? event : event.target.value)} />
            {toggle('free', 'Free')}
            {toggle('todo', 'Needs attention')}
            {manager && toggle('retired', 'Retired')}
            {manager && <Button renderIcon={Add} onClick={() => setAdding(true)}>Add</Button>}
          </TableToolbarContent>
        </TableToolbar>
        <Rows label="Machines" groups={groups} selected={fits ? selected?.id : undefined} onSelect={open} cols={[
          { header: 'Machine', className: 'mc-c-name', cell: (m) => <span className="mc-name"><Picture art={m.art} /><Two sub={m.place ? 'Place' : m.process}><button type="button" onClick={() => open(m)}>{m.name}</button></Two></span> },
          { header: 'Status', className: 'mc-c-status', cell: (m) => <Status machine={m} /> },
          { header: 'Details', className: 'mc-c-details', cell: (m) => <span className="mc-details">{stateOf(m) === 'running' && m.now ? <><span className="mc-clip">{m.now.job}</span><Bar share={m.now.progress} label={`${m.now.job}, progress`} /></> : <span className="mc-clamp" title={reason(m)}>{reason(m)}</span>}</span> },
          { header: 'To do', className: 'mc-c-flags', cell: (m) => <span className="mc-flags">{m.problems.length > 0 && <span title={`${m.problems.length} reported`}><WarningAlt aria-label="Problems" />{m.problems.length}</span>}{due(m) > 0 && <span title="Maintenance is late"><Tools aria-label="Maintenance is late" />{due(m)}</span>}</span> },
        ]} />
      </div>
      {adding && <AddDialog onClose={() => setAdding(false)} />}
    </ListWithPanel>
  );
}

export function MachinesPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'maintenance' ? 'maintenance' : 'machines';
  return (
    <PageShell title="Machines" width="wide" breadcrumbs={[{ label: 'Workshop' }, { label: 'Machines' }]}
      tabs={<PageSectionTabs label="Machines" selected={tab} sections={[{ id: 'machines', label: 'Machines' }, { id: 'maintenance', label: 'Maintenance' }]} onChange={(id) => setParams(id === 'maintenance' ? { tab: id } : {}, { replace: true })} />}>
      {tab === 'machines' ? <List /> : <Plans />}
    </PageShell>
  );
}
