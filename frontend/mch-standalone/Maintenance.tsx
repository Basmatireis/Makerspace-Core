import { useState } from 'react';
import { Button, Checkbox, FormLabel, NumberInput, Select, SelectItem, Stack, TableToolbar, TableToolbarContent, TableToolbarSearch, TextArea, TextInput, Toggle } from '@carbon/react';
import { Add, TrashCan } from '@carbon/icons-react';
import { BatchFilter, type FilterCategory, type FilterValues } from '../src/app/BatchFilter';
import { useNotify } from '../src/app/toasts';
import { Dialog } from './Dialog';
import { DetailPanel, DetailPanelSection } from '../src/app/components/DetailPanel';
import { ListWithPanel, useListPanelLayout } from '../src/app/components/ListWithPanel';
import { Bar, Due, Rows, Two } from './parts';
import { Picture } from './art';
import { byDue, canSet, everyText, GROUPS, ME, newId, progressOf, type Entry, type Interval, type Machine, type Plan } from './model';
import { useStore } from './store';

const PEOPLE = ['Alex Brunner', 'Hannah Fischer', 'Jana Lehner', 'Lea Winter', 'Mia Gruber', 'Nico Maier'];

/** Doing a maintenance: tick off the steps, note what was found, done. The next one counts from now. */
export function DoDialog({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const { machines, begin, stop, finish, report } = useStore();
  const notify = useNotify();
  const machine = machines.find((m) => m.id === plan.machine)!;
  const [ticked, setTicked] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [found, setFound] = useState('');
  const [hasFound, setHasFound] = useState(false);
  const running = machine.working?.plan === plan.id;
  const all = ticked.length === plan.steps.length;
  return (
    <Dialog open size="sm" modalLabel={machine.name} modalHeading={plan.task} primaryButtonText="Done" secondaryButtonText={running ? 'Continue later' : 'Cancel'} onRequestClose={onClose} onRequestSubmit={() => {
      finish(plan, note.trim() || (all || !plan.steps.length ? '' : `${ticked.length} of ${plan.steps.length} steps`));
      if (hasFound && found.trim()) report(machine.id, found.trim(), 'yes');
      notify({ kind: 'success', title: 'Maintenance done', subtitle: `Next: ${everyText(plan.every).toLowerCase()}` });
      onClose();
    }}>
      <Stack gap={6}>
        <dl className="mc-facts">
          <dt>Takes</dt><dd>About {plan.minutes} min</dd>
          {plan.part && <><dt>You need</dt><dd>{plan.part.name} <span className={plan.part.stock.startsWith('None') ? 'mc-late' : 'mc-quiet'}>{plan.part.stock}</span></dd></>}
          <dt>Last time</dt><dd>{plan.done[0] ? `${plan.done[0].at}, ${plan.done[0].by}${plan.done[0].note && `: ${plan.done[0].note}`}` : 'Never'}</dd>
        </dl>
        {plan.blocks && (
          <div className="mc-between">
            <span>{running ? 'The machine is in maintenance.' : 'Take the machine out of use while you work on it?'}</span>
            <Button size="sm" kind="tertiary" onClick={() => (running ? stop(machine.id) : begin(plan))}>{running ? 'Release it' : 'Start'}</Button>
          </div>
        )}
        {plan.steps.length > 0 && (
          <fieldset className="mc-plain">
            <FormLabel>Steps</FormLabel>
            {plan.steps.map((step, i) => (
              <Checkbox key={step} id={`step-${i}`} labelText={step} checked={ticked.includes(step)} onChange={(_, { checked }) => setTicked(checked ? [...ticked, step] : ticked.filter((s) => s !== step))} />
            ))}
          </fieldset>
        )}
        <TextInput id="do-note" labelText="Note (optional)" value={note} onChange={(event) => setNote(event.target.value)} />
        <Checkbox id="do-found" labelText="I found a problem" checked={hasFound} onChange={(_, { checked }) => setHasFound(checked)} />
        {hasFound && <TextInput id="do-problem" labelText="What is wrong?" value={found} onChange={(event) => setFound(event.target.value)} />}
      </Stack>
    </Dialog>
  );
}

const empty = (machine: string): Plan => ({ id: newId(), machine, task: '', every: { days: 90 }, used: {}, steps: [], minutes: 15, who: null, part: null, blocks: true, ahead: 7, done: [] });
export function PlanDialog({ plan, machine, onClose }: { plan?: Plan; machine?: string; onClose: () => void }) {
  const { machines, plans, savePlan, removePlan } = useStore();
  const notify = useNotify();
  const [value, setValue] = useState<Plan>(plan ?? empty(machine ?? ''));
  const [others, setOthers] = useState<string[]>([]);
  const set = (part: Partial<Plan>) => setValue({ ...value, ...part });
  const same = machines.filter((m) => m.id !== value.machine && !m.retired && m.art === machines.find((x) => x.id === value.machine)?.art);
  const number = (key: keyof Interval, label: string) => (
    <NumberInput id={`every-${key}`} label={label} min={0} hideSteppers allowEmpty value={value.every[key] ?? ''} onChange={(_, state) => set({ every: { ...value.every, [key]: Number(state.value) || undefined } })} />
  );
  return (
    <Dialog open size="md" modalHeading={plan ? 'Edit plan' : 'New maintenance plan'} primaryButtonText="Save" secondaryButtonText="Cancel" primaryButtonDisabled={!value.machine || !value.task.trim() || !Object.values(value.every).some(Boolean)} onRequestClose={onClose} onRequestSubmit={() => {
      const clean = { ...value, steps: value.steps.map((s) => s.trim()).filter(Boolean) };
      savePlan(clean);
      others.forEach((id) => savePlan({ ...clean, id: newId(), machine: id, used: {}, done: [] }));
      notify({ kind: 'success', title: 'Plan saved' });
      onClose();
    }}>
      <Stack gap={6}>
        <div className="mc-two">
          <Select id="p-machine" labelText="Machine" value={value.machine} disabled={!!plan} onChange={(event) => { set({ machine: event.target.value }); setOthers([]); }}>
            <SelectItem value="" text="Choose" />
            {machines.filter((m) => !m.retired).map((m) => <SelectItem key={m.id} value={m.id} text={m.name} />)}
          </Select>
          <TextInput id="p-task" labelText="What has to be done?" value={value.task} onChange={(event) => set({ task: event.target.value })} />
        </div>
        {!plan && same.length > 0 && (
          <fieldset className="mc-inline"><FormLabel>Same plan for</FormLabel>{same.map((m) => <Checkbox key={m.id} id={`same-${m.id}`} labelText={m.name} checked={others.includes(m.id)} onChange={(_, { checked }) => setOthers(checked ? [...others, m.id] : others.filter((id) => id !== m.id))} />)}</fieldset>
        )}
        <div>
          <FormLabel>Due after, whichever comes first</FormLabel>
          <div className="mc-three">{number('days', 'Days')}{number('hours', 'Operating hours')}{number('runs', 'Runs')}</div>
        </div>
        <TextArea id="p-steps" labelText="Steps, one per line" rows={4} value={value.steps.join('\n')} onChange={(event) => set({ steps: event.target.value.split('\n') })} />
        <div className="mc-two">
          <Select id="p-who" labelText="Who does it?" value={value.who ?? ''} onChange={(event) => set({ who: event.target.value || null })}>
            <SelectItem value="" text="Whoever has time" />
            {PEOPLE.map((name) => <SelectItem key={name} value={name} text={name} />)}
          </Select>
          <TextInput id="p-part" labelText="Needs from the inventory (optional)" value={value.part?.name ?? ''} onChange={(event) => set({ part: event.target.value ? { name: event.target.value, stock: value.part?.stock ?? '' } : null })} />
          <NumberInput id="p-minutes" label="Takes about (min)" min={0} step={5} value={value.minutes} onChange={(_, state) => set({ minutes: Number(state.value) })} />
          <NumberInput id="p-ahead" label="In the to-dos from (days before)" min={0} value={value.ahead} onChange={(_, state) => set({ ahead: Number(state.value) })} />
        </div>
        <Toggle id="p-blocks" size="sm" labelText="The machine cannot be used meanwhile" labelA="No" labelB="Yes" toggled={value.blocks} onToggle={(blocks) => set({ blocks })} />
        {plan && plans.length > 0 && <Button kind="danger--ghost" size="md" renderIcon={TrashCan} onClick={() => { removePlan(plan.id); onClose(); }}>Delete plan</Button>}
      </Stack>
    </Dialog>
  );
}

export function LogDialog({ machine, onClose }: { machine: string; onClose: () => void }) {
  const { logWork } = useStore();
  const [text, setText] = useState('');
  return (
    <Dialog open size="sm" modalHeading="Log a repair" primaryButtonText="Save" secondaryButtonText="Cancel" primaryButtonDisabled={!text.trim()} onRequestClose={onClose} onRequestSubmit={() => { logWork(machine, text.trim()); onClose(); }}>
      <TextInput id="l-text" labelText="What did you do?" placeholder="Hotend replaced" value={text} onChange={(event) => setText(event.target.value)} data-modal-primary-focus />
    </Dialog>
  );
}

/** One plan: what to do, with what, and who did it last */
function PlanPanel({ plan: p, onDo, onEdit }: { plan: Plan; onDo: () => void; onEdit: () => void }) {
  const { machines, manager } = useStore();
  const m = machines.find((x) => x.id === p.machine)!;
  const progress = progressOf(p);
  const may = canSet(m, manager);
  return (
    <DetailPanel className="mc-panel">
      <header className="mc-panel__head"><Picture art={m.art} size={48} /><div><h2 title={p.task}>{p.task}</h2><p>{m.name}</p></div></header>
      <div className="mc-now"><h3><Due plan={p} /></h3><Bar share={progress.share} tone={progress.tone} label={`${p.task}, ${progress.detail}`} /><small>{progress.detail}. {everyText(p.every)}{Object.values(p.every).filter(Boolean).length > 1 && ', whichever comes first'}.</small></div>
      {may && <div className="mc-buttons mc-buttons--two"><Button size="md" onClick={onDo}>{m.working?.plan === p.id ? 'Continue' : 'Start'}</Button><Button size="md" kind="tertiary" onClick={onEdit}>Edit plan</Button></div>}
      <DetailPanelSection>
        <dl className="mc-facts"><dt>Who</dt><dd>{p.who ?? 'Whoever has time'}</dd><dt>Takes</dt><dd>About {p.minutes} min</dd>{p.part && <><dt>Needs</dt><dd>{p.part.name}, {p.part.stock.toLowerCase()}</dd></>}<dt>Meanwhile</dt><dd>{p.blocks ? 'Machine is out of use' : 'Machine can be used'}</dd></dl>
      </DetailPanelSection>
      {p.steps.length > 0 && <DetailPanelSection title="Steps"><ol className="mc-steps">{p.steps.map((step) => <li key={step}>{step}</li>)}</ol></DetailPanelSection>}
      <DetailPanelSection title="Done before">
        {p.done.length ? <ul className="mc-before">{p.done.map((d) => <li key={`${d.at}${d.hours}`}><Two sub={d.note}>{d.at}</Two><span>{d.by}</span></li>)}</ul> : <p className="mc-quiet">Never.</p>}
      </DetailPanelSection>
    </DetailPanel>
  );
}

const KINDS: Record<Entry['kind'], string> = { status: 'Status', problem: 'Problem', maintenance: 'Maintenance', printer: 'Printer' };
function EntryPanel({ entry: e, machine: m }: { entry: Entry; machine: Machine }) {
  return (
    <DetailPanel className="mc-panel">
      <header className="mc-panel__head"><Picture art={m.art} size={48} /><div><h2 title={e.text}>{e.text}</h2><p>{m.name}</p></div></header>
      <dl className="mc-facts"><dt>What</dt><dd>{KINDS[e.kind]}</dd><dt>When</dt><dd>{e.at}</dd><dt>Who</dt><dd>{e.by ?? 'Reported by the printer'}</dd></dl>
    </DetailPanel>
  );
}

type Row = { id: string; plan?: Plan; entry?: Entry };
/**
 * The plans by when they are due, with the selected row always beside them; for all machines or for one. The table of
 * one machine goes on below the plans with everything that has happened to it.
 */
export function Plans({ machine }: { machine?: string }) {
  const { plans, machines, manager } = useStore();
  const fits = useListPanelLayout();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterValues>({});
  const passes = (key: string, value: string) => !filter[key]?.length || filter[key].includes(value);
  const [picked, setPicked] = useState('');
  const [doing, setDoing] = useState<Plan | null>(null);
  const [editing, setEditing] = useState<{ plan?: Plan } | null>(null);
  const [logging, setLogging] = useState(false);
  const of = (plan: Plan) => machines.find((m) => m.id === plan.machine)!;
  const own = machines.find((m) => m.id === machine);
  const found = (text: string) => text.toLowerCase().includes(query.toLowerCase());
  const due = plans
    .filter((p) => (!machine || p.machine === machine) && passes('kind', 'plan') && passes('due', progressOf(p).tone) && passes('who', p.who ?? '-') && passes('group', of(p).group ?? '-') && found(`${p.task} ${of(p).name} ${p.who ?? ''}`))
    .sort(byDue);
  const past = (own?.log ?? []).filter((e) => passes('kind', e.kind) && found(`${e.text} ${KINDS[e.kind]} ${e.at} ${e.by ?? ''}`));
  const tones = [['late', 'Due'], ['soon', 'Soon'], ['ok', 'Later']] as const;
  const groups: { title: string; rows: Row[] }[] = [
    ...tones.map(([tone, title]) => ({ title, rows: due.filter((p) => progressOf(p).tone === tone).map((p) => ({ id: p.id, plan: p })) })),
    { title: 'History', rows: past.map((e) => ({ id: e.id, entry: e })) },
  ];
  const rows = groups.flatMap((g) => g.rows);
  const selected = rows.find((r) => r.id === picked) ?? rows[0];
  const plan = selected?.plan;
  const may = own ? canSet(own, manager) : true;
  const panel = plan ? <PlanPanel plan={plan} onDo={() => setDoing(plan)} onEdit={() => setEditing({ plan })} /> : selected?.entry && own ? <EntryPanel entry={selected.entry} machine={own} /> : <DetailPanel><p className="mc-quiet">{query || filter.kind?.length ? 'Nothing found.' : 'Nothing planned yet.'}</p></DetailPanel>;
  const categories: FilterCategory[] = own
    ? [{ key: 'kind', label: 'Show', options: [{ id: 'plan', label: 'Planned maintenance' }, { id: 'maintenance', label: 'Maintenance done' }, { id: 'problem', label: 'Problems' }, { id: 'status', label: 'Status changes' }, ...(own.slots ? [{ id: 'printer', label: 'Reported by the printer' }] : [])] }]
    : [
        { key: 'due', label: 'Due', options: tones.map(([id, label]) => ({ id, label })) },
        { key: 'who', label: 'Who', options: [{ id: ME, label: 'You' }, { id: '-', label: 'Whoever has time' }, ...PEOPLE.filter((name) => name !== ME && plans.some((p) => p.who === name)).map((name) => ({ id: name, label: name }))] },
        { key: 'group', label: 'Working group', options: GROUPS.map((g) => ({ id: g, label: g })) },
      ];
  const titleOf = (r: Row) => r.plan?.task ?? r.entry!.text;
  const list = (
    <div className="mc-list">
      <TableToolbar aria-label="Maintenance">
        <TableToolbarContent className="mc-toolbar">
          <TableToolbarSearch persistent placeholder="Search" onChange={(event) => setQuery(typeof event === 'string' ? event : event.target.value)} />
          <BatchFilter id="maintenance" label="Maintenance" categories={categories} applied={filter} onApply={setFilter} onReset={() => setFilter({})} />
          {machine && may && <Button kind="ghost" onClick={() => setLogging(true)}>Log a repair</Button>}
          {may && <Button renderIcon={Add} onClick={() => setEditing({})}>New plan</Button>}
        </TableToolbarContent>
      </TableToolbar>
      <Rows label="Maintenance" empty={own && !query && !filter.kind?.length ? 'No maintenance planned, and nothing has happened yet.' : 'Nothing found.'} selected={fits ? selected?.id : undefined} onSelect={(r) => setPicked(r.id)} groups={groups}
        cols={[
          { header: own ? 'What' : 'Task', className: 'mc-c-task', cell: (r) => <Two sub={r.entry ? KINDS[r.entry.kind] : own ? everyText(r.plan!.every) : of(r.plan!).name}><button type="button" className={r.entry && 'mc-past'} onClick={() => setPicked(r.id)}>{titleOf(r)}</button></Two> },
          { header: own ? 'When' : 'Due', className: 'mc-c-status', cell: ({ plan: p, entry: e }) => (p ? <Due plan={p} /> : e!.at) },
          { header: 'Who', className: 'mc-c-details mc-c-who', cell: ({ plan: p, entry: e }) => (e ? e.by : of(p!).working?.plan === p!.id ? `${of(p!).working!.by} is on it` : (p!.who ?? <span className="mc-quiet">Whoever has time</span>)) },
        ]} />
    </div>
  );
  return (
    <>
      <ListWithPanel panelLabel="Maintenance details" panel={panel}>{list}</ListWithPanel>
      {!fits && picked && selected && !doing && !editing && <Dialog open passiveModal modalHeading="" aria-label={titleOf(selected)} onRequestClose={() => setPicked('')}>{panel}</Dialog>}
      {doing && <DoDialog plan={doing} onClose={() => setDoing(null)} />}
      {editing && <PlanDialog plan={editing.plan} machine={machine} onClose={() => setEditing(null)} />}
      {logging && machine && <LogDialog machine={machine} onClose={() => setLogging(false)} />}
    </>
  );
}
