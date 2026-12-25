/* eslint-disable react-refresh/only-export-components -- PROTOTYPE */
import { useState, type MouseEvent, type ReactNode } from 'react';
import { Button, Checkbox, FormLabel, RadioButton, RadioButtonGroup, Select, SelectItem, Stack, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TextInput } from '@carbon/react';
import { CheckmarkFilled, CircleDash, ErrorFilled, InProgress, Tools, UnknownFilled, WarningAltFilled, WarningFilled } from '@carbon/icons-react';
import { useNotify } from '../src/app/toasts';
import { Dialog } from './Dialog';
import { DoDialog } from './Maintenance';
import { byDue, canSet, ME, progressOf, stateOf, type Machine, type Plan, type Problem, type State, type Use } from './model';
import { useStore } from './store';

// Status ------------------------------------------------------------------------

const STATE: Record<State, { text: string; icon: typeof Tools }> = {
  free: { text: 'Free', icon: CheckmarkFilled },
  running: { text: 'In use', icon: InProgress },
  limits: { text: 'With limits', icon: WarningAltFilled },
  maintenance: { text: 'Maintenance', icon: Tools },
  broken: { text: 'Out of order', icon: ErrorFilled },
  check: { text: 'Still running?', icon: UnknownFilled },
  retired: { text: 'Retired', icon: CircleDash },
};
export const stateText = (m: Machine) => (m.place && stateOf(m) === 'free' ? 'Usable' : STATE[stateOf(m)].text);
/** The status as Carbon shows it in tables: a coloured icon and the word in the normal text colour. */
export function Status({ machine: m, size = 16 }: { machine: Machine; size?: 16 | 24 }) {
  const { icon: Icon } = STATE[stateOf(m)];
  return <span className={`mc-status mc-status--${stateOf(m)}`}><Icon size={size} aria-hidden="true" />{stateText(m)}</span>;
}
/** Why it is so, or what it is doing: one line, the same in every list */
export function reason(m: Machine): string {
  if (m.retired) return m.idle;
  if (m.working?.blocks) return `${m.working.by} is working on it`;
  if (m.use === 'no') return [m.note, m.until && `back around ${m.until}`].filter(Boolean).join(', ');
  if (m.now?.overdue) return m.now.job;
  if (m.now) return m.now.ends === 'unknown' ? m.now.job : `${m.now.left} left`;
  return m.use === 'limits' ? (m.note ?? '') : '';
}

export function Bar({ share, tone = 'run', label }: { share: number; tone?: 'run' | 'ok' | 'soon' | 'late'; label: string }) {
  const value = Math.round(Math.min(1, share) * 100);
  return <span className={`mc-bar mc-bar--${tone}`} role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}><i style={{ inlineSize: `${value}%` }} /></span>;
}

/** Status, reason and the running job: the first thing in the panel and on the page */
export function Now({ machine: m, large }: { machine: Machine; large?: boolean }) {
  const { edit } = useStore();
  const notify = useNotify();
  const blocked = m.use === 'no' || m.working?.blocks;
  const running = m.now && !blocked;
  return (
    <div className={large ? 'mc-now mc-now--large' : 'mc-now'}>
      <h3><Status machine={m} size={large ? 24 : 16} /></h3>
      {m.use !== 'yes' && m.note && <p>{m.note}</p>}
      {m.working?.blocks && <p>{reason(m)}</p>}
      {m.use !== 'yes' && m.setBy && <small>{m.until && `Back around ${m.until}. `}Set by {m.setBy}</small>}
      {running && m.now!.overdue && (
        <>
          <p>“{m.now!.job}” should have ended on {m.now!.ends}. The printer has not reported since.</p>
          <div className="mc-buttons">
            <Button size="md" kind="tertiary" onClick={() => { edit(m.id, () => ({ now: undefined, idle: 'Last job 1 Dec' })); notify({ kind: 'success', title: 'Print ended', subtitle: `${m.name} is free again` }); }}>It has ended</Button>
            <Button size="md" kind="ghost" onClick={() => edit(m.id, (now) => ({ now: { ...now.now!, overdue: undefined, ends: 'unknown', left: '' } }))}>Still running</Button>
          </div>
        </>
      )}
      {running && !m.now!.overdue && (
        <div className="mc-job">
          <div className="mc-between"><span>{m.now!.job}</span><span>{Math.round(m.now!.progress * 100)} %</span></div>
          <Bar share={m.now!.progress} label={`${m.now!.job}, progress`} />
          <div className="mc-between mc-quiet"><span>{m.now!.person}</span><span>{m.now!.ends !== 'unknown' && `${m.now!.left} left, ends ${m.now!.ends}`}</span></div>
        </div>
      )}
      {!m.now && m.use === 'yes' && !m.working?.blocks && m.idle && <small>{m.idle}</small>}
    </div>
  );
}

// Tables ------------------------------------------------------------------------

export type Col<T> = { header: string; cell: (row: T) => ReactNode; className?: string };
/** A plain Carbon table with optional group rows; a click selects the row. */
export function Rows<T extends { id: string }>({ label, cols, groups, selected, onSelect, empty = 'Nothing found.', size = 'xl' }: {
  label: string; cols: Col<T>[]; groups: { title?: string; rows: T[] }[]; selected?: string; onSelect?: (row: T) => void; empty?: string; size?: 'md' | 'lg' | 'xl';
}) {
  const filled = groups.filter((g) => g.rows.length);
  if (!filled.length) return <p className="mc-empty">{empty}</p>;
  return (
    <Table size={size} aria-label={label} className="mc-table">
      <TableHead><TableRow>{cols.map((c) => <TableHeader key={c.header} className={c.className}>{c.header}</TableHeader>)}</TableRow></TableHead>
      {filled.map((g, i) => (
        <TableBody key={g.title ?? i}>
          {g.title && <TableRow className="mc-group"><th scope="rowgroup" colSpan={cols.length}>{g.title}<span>{g.rows.length}</span></th></TableRow>}
          {g.rows.map((row) => (
            <TableRow key={row.id} isSelected={selected === row.id} className={onSelect && 'mc-pick'} onClick={onSelect && ((event: MouseEvent<HTMLElement>) => { if (!(event.target as HTMLElement).closest('a, button, input, label')) onSelect(row); })}>
              {cols.map((c) => <TableCell key={c.header} className={c.className}>{c.cell(row)}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      ))}
    </Table>
  );
}
export const Two = ({ children, sub }: { children: ReactNode; sub?: ReactNode }) => <span className="mc-lines"><span>{children}</span>{sub && <small>{sub}</small>}</span>;

/** Late, soon or later: an icon only when somebody has to act */
export function Due({ plan }: { plan: Plan }) {
  const { tone, due } = progressOf(plan);
  return <span className={`mc-status mc-status--${tone === 'late' ? 'broken' : tone === 'soon' ? 'limits' : 'none'}`}>{tone === 'late' ? <WarningFilled aria-hidden="true" /> : tone === 'soon' ? <WarningAltFilled aria-hidden="true" /> : null}{due}</span>;
}

// Dialogs -----------------------------------------------------------------------

type Choice = 'yes' | 'limits' | 'maintenance' | 'broken';
/** The one place to set the status */
export function StatusDialog({ machine: m, initial, onClose }: { machine: Machine; initial?: Choice; onClose: () => void }) {
  const { setUse } = useStore();
  const notify = useNotify();
  const [choice, setChoice] = useState<Choice>(initial ?? (m.use === 'no' ? (m.why ?? 'broken') : m.use));
  const [note, setNote] = useState(m.note ?? '');
  const [until, setUntil] = useState(m.until ?? '');
  const [solved, setSolved] = useState(m.problems.filter((p) => p.use !== 'yes').map((p) => p.id));
  const free = choice === 'yes';
  return (
    <Dialog open size="sm" modalLabel={m.name} modalHeading="Change status" primaryButtonText="Save" secondaryButtonText="Cancel" primaryButtonDisabled={!free && !note.trim()} onRequestClose={onClose} onRequestSubmit={() => {
      setUse(m.id, free ? { use: 'yes' } : { use: choice === 'limits' ? 'limits' : 'no', why: choice === 'limits' ? undefined : choice, note: note.trim(), until: until.trim() || undefined }, free ? solved : []);
      notify({ kind: 'success', title: 'Status changed' });
      onClose();
    }}>
      <Stack gap={6}>
        <RadioButtonGroup legendText="Status" name="status" orientation="vertical" valueSelected={choice} onChange={(value) => setChoice(value as Choice)}>
          <RadioButton id="st-yes" value="yes" labelText="Can be used" />
          <RadioButton id="st-limits" value="limits" labelText="Can be used with limits" />
          <RadioButton id="st-maintenance" value="maintenance" labelText="In maintenance" />
          <RadioButton id="st-broken" value="broken" labelText="Out of order" />
        </RadioButtonGroup>
        {!free && <TextInput id="st-note" labelText={choice === 'limits' ? 'What does not work?' : choice === 'broken' ? 'What is wrong?' : 'What is being done?'} value={note} onChange={(event) => setNote(event.target.value)} />}
        {!free && <TextInput id="st-until" labelText="Back around (optional)" placeholder="8 Jan" value={until} onChange={(event) => setUntil(event.target.value)} />}
        {free && m.problems.length > 0 && (
          <fieldset className="mc-plain"><FormLabel>These problems are solved</FormLabel>{m.problems.map((p) => <Checkbox key={p.id} id={`solved-${p.id}`} labelText={p.text} checked={solved.includes(p.id)} onChange={(_, { checked }) => setSolved(checked ? [...solved, p.id] : solved.filter((id) => id !== p.id))} />)}</fieldset>
        )}
      </Stack>
    </Dialog>
  );
}

export function ReportDialog({ machine: m, onClose }: { machine: Machine; onClose: () => void }) {
  const { report } = useStore();
  const notify = useNotify();
  const [text, setText] = useState('');
  const [use, setUse] = useState<Use>('yes');
  return (
    <Dialog open size="sm" modalLabel={m.name} modalHeading="Report a problem" primaryButtonText="Report" secondaryButtonText="Cancel" primaryButtonDisabled={!text.trim()} onRequestClose={onClose} onRequestSubmit={() => {
      report(m.id, text.trim(), use);
      notify({ kind: 'success', title: 'Problem reported', subtitle: `${m.group ?? 'Management'} will see it` });
      onClose();
    }}>
      <Stack gap={6}>
        {m.problems.length > 0 && <div className="mc-known"><FormLabel>Already reported</FormLabel><ul>{m.problems.map((p) => <li key={p.id}>{p.text}</li>)}</ul></div>}
        <TextInput id="r-text" labelText="What is wrong?" value={text} onChange={(event) => setText(event.target.value)} data-modal-primary-focus />
        <RadioButtonGroup legendText="Can it still be used?" name="r-use" orientation="vertical" valueSelected={use} onChange={(value) => setUse(value as Use)}>
          <RadioButton id="r-yes" value="yes" labelText="Yes" />
          <RadioButton id="r-limits" value="limits" labelText="With limits" />
          <RadioButton id="r-no" value="no" labelText="No, take it out of use" />
        </RadioButtonGroup>
      </Stack>
    </Dialog>
  );
}

export const StatusButton = ({ machine: m, onClick, main }: { machine: Machine; onClick: () => void; main?: boolean }) => {
  const { manager } = useStore();
  return canSet(m, manager) && !m.retired ? <Button kind={main ? 'primary' : 'tertiary'} size={main ? 'lg' : 'md'} onClick={onClick}>Change status</Button> : null;
};

// To do -------------------------------------------------------------------------

/** A reported problem is a ticket of the working group; the machine and the ticket list show the same one. */
export function TicketOwner({ machine: m, problem: p }: { machine: Machine; problem: Problem }) {
  const { manager, take } = useStore();
  if (!p.owner) return <>reported by {p.by}, {p.at}</>;
  const mine = p.owner === ME;
  return <>{mine ? 'you are on it' : `${p.owner} is on it`}{canSet(m, manager) && <button type="button" className="mc-textlink" onClick={() => take(m.id, p.id, mine ? null : ME)}>{mine ? 'Give back' : 'Take over'}</button>}</>;
}
export function TicketAction({ machine: m, problem: p }: { machine: Machine; problem: Problem }) {
  const { manager, solve, take } = useStore();
  const [freeing, setFreeing] = useState(false);
  if (!canSet(m, manager)) return null;
  return (
    <>
      {p.owner
        ? <Button kind="ghost" size="sm" onClick={() => (m.use === 'yes' || p.use === 'yes' ? solve(m.id, p.id) : setFreeing(true))}>Solved</Button>
        : <Button kind="ghost" size="sm" onClick={() => take(m.id, p.id, ME)}>I'll do it</Button>}
      {freeing && <StatusDialog machine={m} initial="yes" onClose={() => setFreeing(false)} />}
    </>
  );
}

/** What somebody has to do on this machine: reported problems first, then maintenance that is due. One action per row. */
export function ToDo({ machine: m }: { machine: Machine }) {
  const { manager, plans } = useStore();
  const [doing, setDoing] = useState<Plan | null>(null);
  const own = plans.filter((p) => p.machine === m.id).sort(byDue);
  const due = own.filter((p) => progressOf(p).tone !== 'ok');
  const next = own.find((p) => progressOf(p).tone === 'ok');
  const inside = canSet(m, manager);
  return (
    <>
      {m.problems.length + due.length > 0 && (
        <ul className="mc-todo">
          {m.problems.map((p) => (
            <li key={p.id}>
              <WarningAltFilled className={`mc-mark mc-mark--${p.use}`} aria-label="Problem" />
              <Two sub={<>Ticket, {p.also > 0 && `noticed by ${p.also + 1}, `}<TicketOwner machine={m} problem={p} /></>}>{p.text}</Two>
              <TicketAction machine={m} problem={p} />
            </li>
          ))}
          {due.map((p) => (
            <li key={p.id}>
              <Tools className="mc-mark" aria-label="Maintenance" />
              <Two sub={<Due plan={p} />}>{p.task}</Two>
              {inside && <Button kind="ghost" size="sm" onClick={() => setDoing(p)}>{m.working?.plan === p.id ? 'Continue' : 'Start'}</Button>}
            </li>
          ))}
        </ul>
      )}
      {m.problems.length + due.length === 0 && <p className="mc-quiet">Nothing to do.{next && ` Next: ${next.task.toLowerCase()} ${progressOf(next).due.toLowerCase()}.`}</p>}
      {doing && <DoDialog plan={doing} onClose={() => setDoing(null)} />}
    </>
  );
}
