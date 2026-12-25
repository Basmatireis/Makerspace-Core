// The places outside Machines that show something of it: they read, Workshop writes.
import { useState } from 'react';
import { Button, Link as CarbonLink } from '@carbon/react';
import { ArrowRight, Tools, WarningAltFilled } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { PageSectionTabs } from '../src/features/machinelogbook/components/machineParts';
import { Picture } from './art';
import { DoDialog } from './Maintenance';
import { byDue, canSet, GROUPS, ME, progressOf, type Machine, type Plan, type Problem } from './model';
import { StackCard as Card } from '../src/app/components/CardList';
import { Due, Rows, Status, TicketAction, TicketOwner, Two } from './parts';
import { useStore } from './store';

const to = (m: Machine) => `/workshop/machines/${m.id}`;
function States({ items }: { items: Machine[] }) {
  return (
    <ul className="mc-states">
      {items.map((m) => (
        <li key={m.id}><Picture art={m.art} size={32} /><span><CarbonLink as={Link} to={to(m)}>{m.name}</CarbonLink>{(m.note || m.now?.overdue) && <small>{m.note ?? m.now?.overdue}{m.until && ` · back around ${m.until}`}</small>}</span><Status machine={m} /></li>
      ))}
    </ul>
  );
}
const Rest = ({ children }: { children: string }) => <p className="mc-rest">{children}</p>;

export function GroupPage() {
  const { machines } = useStore();
  const [group, setGroup] = useState(GROUPS[0]);
  return (
    <PageShell title={group} width="wide" breadcrumbs={[{ label: 'Working groups' }, { label: group }]} tabs={<PageSectionTabs label="Working groups" selected={group} sections={GROUPS.map((g) => ({ id: g, label: g }))} onChange={setGroup} />}>
      <div className="mc-half">
        <Card title="Our machines" action={<Button as={Link} to={`/workshop/machines`} kind="ghost" size="sm" renderIcon={ArrowRight}>Open in Workshop</Button>}>
          <States items={machines.filter((m) => m.group === group && !m.retired)} />
        </Card>
        <Rest>People, notes, purchases and projects stay as they are.</Rest>
      </div>
    </PageShell>
  );
}

const TODOS = [
  { id: 't0', title: 'Prepare the soldering course', due: 'In 3 days', days: 3, who: ME, tone: 'soon' },
  { id: 't1', title: 'Order PLA black and white', due: 'In 2 days', days: 2, who: 'Alex Brunner', tone: 'soon' },
  { id: 't2', title: 'Sort the box with failed prints', due: 'In 9 days', days: 9, who: null, tone: 'ok' },
];
type Task = { id: string; plan?: Plan; todo?: (typeof TODOS)[number]; ticket?: { machine: Machine; problem: Problem } };
/** Tickets are the problems reported on machines. The to-dos: maintenance shows up by itself a few days before it is due, and is ticked off with the same dialog. */
export function TasksPage() {
  const { plans, machines, manager } = useStore();
  const [doing, setDoing] = useState<Plan | null>(null);
  const machineOf = (p: Plan) => machines.find((m) => m.id === p.machine)!;
  const soon = plans.filter((p) => progressOf(p).tone !== 'ok' && (manager || machineOf(p).group === '3D printing')).sort(byDue);
  const todos: Task[] = [...soon.map((p) => ({ id: p.id, days: progressOf(p).days, plan: p })), ...TODOS.map((t) => ({ id: t.id, days: t.days, todo: t }))].sort((a, b) => a.days - b.days);
  const tickets: Task[] = machines.filter((m) => m.group && !m.retired && (manager || m.group === '3D printing')).flatMap((m) => m.problems.map((problem) => ({ id: problem.id, ticket: { machine: m, problem } })));
  return (
    <PageShell title="Tickets & to-dos" width="wide" breadcrumbs={[{ label: 'Working groups' }, { label: 'Tickets & to-dos' }]}>
      <div className="mc-list">
        <Rows<Task> label="Tickets and to-dos" groups={[{ title: 'Tickets', rows: tickets }, { title: 'To-dos', rows: todos }]} cols={[
          { header: 'What', className: 'mc-c-name', cell: ({ plan: p, todo: t, ticket: k }) => { const m = k?.machine ?? (p && machineOf(p)); return <Two sub={m ? <CarbonLink as={Link} size="sm" to={`${to(m)}${p ? '?tab=maintenance' : ''}`}>{m.name}</CarbonLink> : '3D printing'}>{k?.problem.text ?? p?.task ?? t?.title}</Two>; } },
          { header: 'Kind', className: 'mc-wide', cell: ({ plan: p, ticket: k }) => (p ? <span className="mc-status"><Tools aria-hidden="true" />Maintenance</span> : k ? <span className="mc-status"><WarningAltFilled aria-hidden="true" />Problem</span> : 'To-do') },
          { header: 'Due', className: 'mc-c-status', cell: ({ plan: p, todo: t }) => (p ? <Due plan={p} /> : t?.due) },
          { header: 'Who', className: 'mc-wide', cell: ({ plan: p, todo: t, ticket: k }) => (k ? <span className="mc-owner"><TicketOwner {...k} /></span> : p?.who ?? t?.who ?? <span className="mc-quiet">Whoever has time</span>) },
          { header: 'Action', className: 'mc-c-act', cell: ({ plan: p, ticket: k }) => (k ? <TicketAction {...k} /> : p && canSet(machineOf(p), manager) && <Button kind="ghost" size="sm" onClick={() => setDoing(p)}>Start</Button>) },
        ]} />
      </div>
      {doing && <DoDialog plan={doing} onClose={() => setDoing(null)} />}
    </PageShell>
  );
}

/** What is set up once: it moves out of the tabs of Machines */
export function SetupPage() {
  const { machines } = useStore();
  const processes = [...new Set(machines.filter((m) => !m.place).map((m) => m.process))];
  return (
    <PageShell title="Machine setup" width="wide" breadcrumbs={[{ label: 'Settings' }, { label: 'Machine setup' }]}>
      <div className="mc-half">
        <Card title="Processes" count={processes.length}><ul className="mc-states mc-states--plain">{processes.map((p) => <li key={p}><span>{p}</span><small>{machines.filter((m) => m.process === p && !m.retired).length || 'No'} {machines.filter((m) => m.process === p && !m.retired).length === 1 ? 'machine' : 'machines'}</small></li>)}</ul></Card>
        <Card title="Printer error codes"><p>The catalogue of error codes and its download move here from the “Printers” tab. The errors of one printer are in its Maintenance tab.</p></Card>
      </div>
    </PageShell>
  );
}

