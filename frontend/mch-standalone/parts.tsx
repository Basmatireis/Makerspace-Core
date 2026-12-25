/* eslint-disable react-refresh/only-export-components -- PROTOTYPE */
import { useState, type ReactNode } from 'react';
import { Button, Checkbox, ContentSwitcher, FormLabel, Modal, RadioButton, RadioButtonGroup, Select, SelectItem, Stack, Switch, Tag, TextInput } from '@carbon/react';
import { CheckmarkFilled, CircleDash, ErrorFilled, InProgress, Tools, WarningAltFilled, WarningFilled } from '@carbon/icons-react';
import { useNotify } from '../src/app/toasts';
import { Picture } from './art';
import { canSet, stateOf, type Machine, type Problem, type State, type Use } from './model';
import { useStore } from './store';

export const STATE: Record<State, { text: string; icon: typeof Tools; tag: 'green' | 'blue' | 'magenta' | 'red' | 'purple' | 'gray' }> = {
  free: { text: 'Free', icon: CheckmarkFilled, tag: 'green' },
  running: { text: 'Running', icon: InProgress, tag: 'blue' },
  limits: { text: 'With limits', icon: WarningAltFilled, tag: 'magenta' },
  maintenance: { text: 'Maintenance', icon: Tools, tag: 'purple' },
  broken: { text: 'Out of order', icon: ErrorFilled, tag: 'red' },
  check: { text: 'Please check', icon: WarningFilled, tag: 'magenta' },
  retired: { text: 'Retired', icon: CircleDash, tag: 'gray' },
};
export const stateText = (m: Machine) => (m.place && stateOf(m) === 'free' ? 'Usable' : STATE[stateOf(m)].text);
export function StateTag({ machine, size = 'md' }: { machine: Machine; size?: 'sm' | 'md' }) {
  const { icon, tag } = STATE[stateOf(machine)];
  return <Tag type={tag} size={size} renderIcon={icon} className="mc-tag">{stateText(machine)}</Tag>;
}

export function Card({ title, count, action, children, className = '' }: { title?: string; count?: number; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`mc-card ${className}`}>
      {title && <header><h2>{title}{count !== undefined && <span className="mc-quiet"> {count}</span>}</h2>{action}</header>}
      {children}
    </section>
  );
}

export function Bar({ share, tone = 'run', label }: { share: number; tone?: 'run' | 'ok' | 'soon' | 'late'; label: string }) {
  const value = Math.round(Math.min(1, share) * 100);
  return <span className={`mc-bar mc-bar--${tone}`} role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}><i style={{ inlineSize: `${value}%` }} /></span>;
}

/** What is going on, in one or two lines */
export function Doing({ machine: m }: { machine: Machine }) {
  const { edit } = useStore();
  const notify = useNotify();
  if (m.working?.blocks) return <span className="mc-doing"><span>Maintenance by {m.working.by}</span><small>Since a moment ago</small></span>;
  if (m.use === 'no') return <span className="mc-doing"><span>{m.note || 'No reason given'}</span>{m.until && <small>Back around {m.until}</small>}</span>;
  if (m.now?.overdue)
    return (
      <span className="mc-doing">
        <span>Is “{m.now.job}” still running?</span>
        <small>{m.now.overdue}</small>
        <span className="mc-answers">
          <Button size="sm" kind="tertiary" onClick={(event) => {
            event.stopPropagation();
            edit(m.id, () => ({ now: undefined, idle: 'Last job 1 Dec' }));
            notify({ kind: 'success', title: 'Print ended', subtitle: `${m.name} is free again` });
          }}>No, it ended</Button>
          <Button size="sm" kind="ghost" onClick={(event) => {
            event.stopPropagation();
            edit(m.id, (now) => ({ now: { ...now.now!, overdue: undefined, ends: 'unknown', left: 'End unknown' } }));
          }}>Yes</Button>
        </span>
      </span>
    );
  return (
    <span className="mc-doing">
      {m.now ? (
        <>
          <span>{m.now.job} <span className="mc-quiet">for {m.now.person}</span></span>
          <Bar share={m.now.progress} label={`${m.now.job}, progress`} />
          <small>{m.now.left}{m.now.ends !== 'unknown' && ` left, done ${m.now.ends}`}</small>
        </>
      ) : (
        m.use !== 'limits' && m.idle && <small>{m.idle}</small>
      )}
      {m.use === 'limits' && <span className="mc-limit">{m.note}</span>}
    </span>
  );
}

const USES: { use: Use; text: string }[] = [{ use: 'yes', text: 'Yes' }, { use: 'limits', text: 'With limits' }, { use: 'no', text: 'No' }];
export function UseSwitch({ value, onChange, size }: { value: Use; onChange: (use: Use) => void; size?: 'sm' | 'md' }) {
  return (
    <ContentSwitcher key={value} className={`mc-use mc-use--${value}`} size={size} aria-label="Can it be used?" selectedIndex={USES.findIndex((u) => u.use === value)} onChange={({ name }) => onChange(name as Use)}>
      {USES.map(({ use, text }) => <Switch key={use} name={use} text={text} />)}
    </ContentSwitcher>
  );
}

/** The one place to set the status. It opens in place, without a dialog. */
export function UseCard({ machine: m }: { machine: Machine }) {
  const { manager, setUse } = useStore();
  const notify = useNotify();
  const [draft, setDraft] = useState<{ use: Use; why: 'broken' | 'maintenance'; note: string; until: string; solved: string[] } | null>(null);
  const start = (use: Use) =>
    use === m.use ? setDraft(null) : setDraft({ use, why: m.why ?? 'broken', note: m.use === 'yes' ? '' : (m.note ?? ''), until: m.until ?? '', solved: m.problems.filter((p) => p.use !== 'yes').map((p) => p.id) });
  const detail = [m.use === 'no' && (m.why === 'maintenance' ? 'Maintenance' : 'Out of order'), m.note, m.until && `back around ${m.until}`].filter(Boolean).join(' · ');
  if (!canSet(m, manager))
    return <div className="mc-usecard"><p>{m.use === 'yes' ? 'Can be used' : detail}</p><small>{m.group ? `${m.group} sets this. Report a problem when something is wrong.` : 'Management sets this.'}</small></div>;
  const edit = draft ?? (m.use === 'yes' ? null : { use: m.use, why: m.why ?? 'broken', note: m.note ?? '', until: m.until ?? '', solved: [] });
  const change = (part: Partial<NonNullable<typeof draft>>) => setDraft({ ...edit!, ...part });
  return (
    <div className="mc-usecard">
      <FormLabel>Can it be used?</FormLabel>
      <UseSwitch value={draft?.use ?? m.use} onChange={start} />
      {edit && edit.use !== 'yes' && (
        <>
          {edit.use === 'no' && (
            <RadioButtonGroup legendText="Why?" name={`why-${m.id}`} valueSelected={edit.why} onChange={(why) => change({ why: why as 'broken' })}>
              <RadioButton id={`why-b-${m.id}`} labelText="Out of order" value="broken" />
              <RadioButton id={`why-m-${m.id}`} labelText="Maintenance" value="maintenance" />
            </RadioButtonGroup>
          )}
          <TextInput id={`note-${m.id}`} labelText={edit.use === 'no' ? 'What is wrong?' : 'What does not work?'} value={edit.note} onChange={(event) => change({ note: event.target.value })} />
          <TextInput id={`until-${m.id}`} labelText="Back around (optional)" placeholder="8 Jan" value={edit.until} onChange={(event) => change({ until: event.target.value })} />
        </>
      )}
      {draft?.use === 'yes' && m.problems.length > 0 && (
        <fieldset className="mc-solved">
          <FormLabel>Also solved</FormLabel>
          {m.problems.map((p) => (
            <Checkbox key={p.id} id={`solved-${p.id}`} labelText={p.text} checked={draft.solved.includes(p.id)} onChange={(_, { checked }) => change({ solved: checked ? [...draft.solved, p.id] : draft.solved.filter((id) => id !== p.id) })} />
          ))}
        </fieldset>
      )}
      {draft ? (
        <div className="mc-buttons">
          <Button size="md" disabled={draft.use !== 'yes' && !draft.note.trim()} onClick={() => {
            setUse(m.id, draft.use === 'yes' ? { use: 'yes' } : { use: draft.use, why: draft.use === 'no' ? draft.why : undefined, note: draft.note.trim(), until: draft.until.trim() || undefined }, draft.use === 'yes' ? draft.solved : []);
            setDraft(null);
            notify({ kind: 'success', title: 'Saved', subtitle: 'The dashboard, kiosk and website show it too' });
          }}>Save</Button>
          <Button size="md" kind="ghost" onClick={() => setDraft(null)}>Cancel</Button>
        </div>
      ) : m.setBy && m.use !== 'yes' ? <small>Set by {m.setBy}</small> : null}
    </div>
  );
}

const EFFECT: Record<Use, string> = { yes: 'Can still be used', limits: 'With limits', no: 'Cannot be used' };
export function Problems({ machine: m }: { machine: Machine }) {
  const { manager, solve, take } = useStore();
  const notify = useNotify();
  const inside = canSet(m, manager);
  if (!m.problems.length) return <p className="mc-quiet">Nothing reported.</p>;
  return (
    <ul className="mc-problems">
      {m.problems.map((p: Problem) => (
        <li key={p.id}>
          <strong>{p.text}</strong>
          <small>{EFFECT[p.use]} · {p.by}, {p.at}{p.also > 0 && ` · ${p.also} more have this`}</small>
          <div className="mc-row-actions">
            {p.owner ? <span className="mc-quiet">{p.owner} is on it</span> : inside ? <Button kind="ghost" size="sm" onClick={() => take(m.id, p.id)}>I'll do it</Button> : <span className="mc-quiet">Nobody is on it yet</span>}
            {inside && <Button kind="ghost" size="sm" onClick={() => { solve(m.id, p.id); notify({ kind: 'success', title: 'Problem solved', subtitle: m.use === 'yes' ? undefined : `${m.name} is still marked “${stateText(m)}”` }); }}>Solved</Button>}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ReportDialog({ machine, onClose }: { machine?: Machine; onClose: () => void }) {
  const { machines, report } = useStore();
  const notify = useNotify();
  const [id, setId] = useState(machine?.id ?? '');
  const [text, setText] = useState('');
  const [use, setUse] = useState<Use>('yes');
  const target = machines.find((m) => m.id === id);
  return (
    <Modal open size="sm" modalHeading={machine ? `Report a problem with ${machine.name}` : 'Report a problem'} primaryButtonText="Report" secondaryButtonText="Cancel" primaryButtonDisabled={!target || !text.trim()} onRequestClose={onClose} onRequestSubmit={() => {
      report(id, text.trim(), use);
      notify({ kind: 'success', title: 'Reported', subtitle: `${target?.group ?? 'Management'} will see it` });
      onClose();
    }}>
      <Stack gap={6}>
        {!machine && (
          <Select id="r-machine" labelText="Machine or place" value={id} onChange={(event) => setId(event.target.value)}>
            <SelectItem value="" text="Choose" />
            {machines.filter((m) => !m.retired).map((m) => <SelectItem key={m.id} value={m.id} text={m.name} />)}
          </Select>
        )}
        <TextInput id="r-text" labelText="What is wrong?" value={text} onChange={(event) => setText(event.target.value)} data-modal-primary-focus />
        <div><FormLabel>Can it still be used?</FormLabel><UseSwitch value={use} onChange={setUse} /></div>
        {target && target.problems.length > 0 && (
          <div className="mc-known"><FormLabel>Already reported</FormLabel><ul>{target.problems.map((p) => <li key={p.id}>{p.text}</li>)}</ul></div>
        )}
      </Stack>
    </Modal>
  );
}

export function Name({ machine: m, children }: { machine: Machine; children: ReactNode }) {
  return <span className="mc-name"><Picture art={m.art} progress={m.now?.progress} />{children}</span>;
}
