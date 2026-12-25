import { useState } from 'react';
import { Button, Checkbox, FormLabel, IconButton, Modal, NumberInput, Select, SelectItem, Stack, TableToolbar, TableToolbarContent, TableToolbarSearch, TextArea, TextInput, Toggle } from '@carbon/react';
import { Add, Edit, TrashCan } from '@carbon/icons-react';
import { useNotify } from '../src/app/toasts';
import { Bar } from './parts';
import { Picture } from './art';
import { byDue, canSet, everyText, ME, newId, progressOf, type Interval, type Plan } from './model';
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
    <Modal open size="sm" modalLabel={machine.name} modalHeading={plan.task} primaryButtonText="Done" secondaryButtonText={running ? 'Continue later' : 'Cancel'} onRequestClose={onClose} onRequestSubmit={() => {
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
          <fieldset className="mc-steps">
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
    </Modal>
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
    <Modal open size="md" modalHeading={plan ? 'Edit plan' : 'New maintenance plan'} primaryButtonText="Save" secondaryButtonText="Cancel" primaryButtonDisabled={!value.machine || !value.task.trim() || !Object.values(value.every).some(Boolean)} onRequestClose={onClose} onRequestSubmit={() => {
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
    </Modal>
  );
}

export function LogDialog({ machine, onClose }: { machine: string; onClose: () => void }) {
  const { logWork } = useStore();
  const [text, setText] = useState('');
  return (
    <Modal open size="sm" modalHeading="Log a repair" primaryButtonText="Save" secondaryButtonText="Cancel" primaryButtonDisabled={!text.trim()} onRequestClose={onClose} onRequestSubmit={() => { logWork(machine, text.trim()); onClose(); }}>
      <TextInput id="l-text" labelText="What did you do?" placeholder="Hotend replaced" value={text} onChange={(event) => setText(event.target.value)} data-modal-primary-focus />
    </Modal>
  );
}

/** Plans sorted by what is due next; for all machines or for one. */
export function PlanList({ machine }: { machine?: string }) {
  const { plans, machines, manager } = useStore();
  const [query, setQuery] = useState('');
  const [mine, setMine] = useState(false);
  const [doing, setDoing] = useState<Plan | null>(null);
  const [editing, setEditing] = useState<{ plan?: Plan } | null>(null);
  const [logging, setLogging] = useState(false);
  const nameOf = (plan: Plan) => machines.find((m) => m.id === plan.machine)!;
  const rows = plans
    .filter((p) => (!machine || p.machine === machine) && (!mine || p.who === ME || (!p.who && canSet(nameOf(p), false))) && `${p.task} ${nameOf(p).name} ${p.who ?? ''}`.toLowerCase().includes(query.toLowerCase()))
    .sort(byDue);
  const past = machine ? rows.flatMap((p) => p.done.map((d) => ({ ...d, task: p.task }))).sort((a, b) => b.hours - a.hours) : [];
  const editable = (plan: Plan) => canSet(nameOf(plan), manager);
  const may = machine ? canSet(machines.find((m) => m.id === machine)!, manager) : true;
  return (
    <div className="mc-list">
      <TableToolbar aria-label="Maintenance">
        <TableToolbarContent className="mc-toolbar">
          {machine ? <span className="mc-grow" /> : <TableToolbarSearch persistent placeholder="Search" onChange={(event) => setQuery(typeof event === 'string' ? event : event.target.value)} />}
          {!machine && <Button kind="ghost" aria-pressed={mine} className="mc-toggle" onClick={() => setMine(!mine)}>For me</Button>}
          {machine && may && <Button kind="ghost" onClick={() => setLogging(true)}>Log a repair</Button>}
          {may && <Button renderIcon={Add} onClick={() => setEditing({})}>New plan</Button>}
        </TableToolbarContent>
      </TableToolbar>
      {rows.length === 0 && <p className="mc-empty">{machine ? 'No maintenance planned for this machine.' : 'Nothing found.'}</p>}
      <ul>
        {rows.map((plan) => {
          const progress = progressOf(plan);
          const m = nameOf(plan);
          return (
            <li key={plan.id} className={`mc-plan${machine ? ' mc-plan--one' : ''}`}>
              {!machine && <Picture art={m.art} size={48} />}
              <div className="mc-plan__what"><strong>{plan.task}</strong><small>{machine ? '' : `${m.name} · `}{everyText(plan.every)}</small></div>
              <div className="mc-plan__due"><span className={progress.tone === 'late' ? 'mc-late' : ''}>{progress.due}</span><Bar share={progress.share} tone={progress.tone} label={`${plan.task}, ${progress.detail}`} /><small>{progress.detail}</small></div>
              <div className="mc-plan__who">{plan.who ?? <span className="mc-quiet">Whoever has time</span>}{m.working?.plan === plan.id && <small>{m.working.by} is on it now</small>}</div>
              <div className="mc-plan__act">
                {editable(plan) && <IconButton kind="ghost" size="md" label="Edit plan" align="left" onClick={() => setEditing({ plan })}><Edit /></IconButton>}
                {editable(plan) && <Button kind={progress.tone === 'ok' ? 'ghost' : 'tertiary'} size="md" onClick={() => setDoing(plan)}>{m.working?.plan === plan.id ? 'Continue' : 'Do it'}</Button>}
              </div>
            </li>
          );
        })}
      </ul>
      {past.length > 0 && (
        <>
          <h2 className="mc-list__head">Done <span>{past.length}</span></h2>
          <ul>{past.map((d) => <li key={`${d.task}${d.at}${d.hours}`} className="mc-past"><span>{d.at}</span><span>{d.task}{d.note && <small>{d.note}</small>}</span><span>{d.by}</span><span className="mc-quiet">at {d.hours} h</span></li>)}</ul>
        </>
      )}
      {doing && <DoDialog plan={doing} onClose={() => setDoing(null)} />}
      {editing && <PlanDialog plan={editing.plan} machine={machine} onClose={() => setEditing(null)} />}
      {logging && machine && <LogDialog machine={machine} onClose={() => setLogging(false)} />}
    </div>
  );
}
