// The places outside Machines that show something of it: they read, Workshop writes.
import { useState } from 'react';
import { Button, Link as CarbonLink, Tag } from '@carbon/react';
import { ArrowRight, Tools } from '@carbon/icons-react';
import { Link, useParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { useNotify } from '../src/app/toasts';
import { PageSectionTabs } from '../src/features/machinelogbook/components/machineParts';
import { Picture } from './art';
import { DoDialog } from './Maintenance';
import { byDue, canSet, everyText, GROUPS, progressOf, stateOf, type Machine, type Plan } from './model';
import { Card, Doing, Problems, ReportDialog, StateTag } from './parts';
import { useStore } from './store';

const to = (m: Machine) => `/workshop/machines/${m.id}`;
function States({ items }: { items: Machine[] }) {
  return (
    <ul className="mc-states">
      {items.map((m) => (
        <li key={m.id}><Picture art={m.art} progress={m.now?.progress} size={40} /><span><CarbonLink as={Link} to={to(m)}>{m.name}</CarbonLink>{(m.note || m.now?.overdue) && <small>{m.note ?? m.now?.overdue}{m.until && ` · back around ${m.until}`}</small>}</span><StateTag machine={m} size="sm" /></li>
      ))}
    </ul>
  );
}
const Rest = ({ children }: { children: string }) => <p className="mc-rest">{children}</p>;

export function DashboardPage() {
  const { machines } = useStore();
  const live = machines.filter((m) => !m.retired);
  const attention = live.filter((m) => m.use !== 'yes' || stateOf(m) === 'check');
  return (
    <PageShell title="Dashboard" width="wide">
      <div className="mc-half">
        <Card title="Machines" action={<Button as={Link} to="/workshop/machines" kind="ghost" size="sm" renderIcon={ArrowRight}>All machines</Button>}>
          <p>{live.filter((m) => !m.place && ['free', 'limits'].includes(stateOf(m))).length} free, {live.filter((m) => stateOf(m) === 'running').length} running</p>
          <States items={attention} />
        </Card>
        <Rest>The rest of the dashboard stays as it is.</Rest>
      </div>
    </PageShell>
  );
}

export function GroupPage() {
  const { machines } = useStore();
  const [group, setGroup] = useState(GROUPS[0]);
  return (
    <PageShell title={group} width="wide" breadcrumbs={[{ label: 'Working groups' }, { label: group }]} tabs={<PageSectionTabs label="Working groups" selected={group} sections={GROUPS.map((g) => ({ id: g, label: g }))} onChange={setGroup} />}>
      <div className="mc-half">
        <Card title="Our machines" action={<Button as={Link} to={`/workshop/machines?group=${encodeURIComponent(group)}`} kind="ghost" size="sm" renderIcon={ArrowRight}>Open in Workshop</Button>}>
          <States items={machines.filter((m) => m.group === group && !m.retired)} />
        </Card>
        <Rest>People, notes, purchases and projects stay as they are.</Rest>
      </div>
    </PageShell>
  );
}

const TODOS = [
  { id: 't1', title: 'Order PLA black and white', due: 'In 2 days', days: 2, who: 'Alex Brunner', tone: 'soon' },
  { id: 't2', title: 'Sort the box with failed prints', due: 'In 9 days', days: 9, who: null, tone: 'ok' },
];
/** The to-dos: maintenance shows up by itself a few days before it is due, and is ticked off with the same dialog. */
export function TasksPage() {
  const { plans, machines, manager } = useStore();
  const [doing, setDoing] = useState<Plan | null>(null);
  const machineOf = (p: Plan) => machines.find((m) => m.id === p.machine)!;
  const soon = plans.filter((p) => progressOf(p).tone !== 'ok' && (manager || machineOf(p).group === '3D printing')).sort(byDue);
  const rows = [...soon.map((p) => ({ days: progressOf(p).days, plan: p, todo: null })), ...TODOS.map((t) => ({ days: t.days, plan: null, todo: t }))].sort((a, b) => a.days - b.days);
  return (
    <PageShell title="Tickets & to-dos" width="wide" breadcrumbs={[{ label: 'Working groups' }, { label: 'Tickets & to-dos' }]}>
      <div className="mc-list">
        <h2 className="mc-list__head">To-dos <span>{rows.length}</span></h2>
        <ul>
          {rows.map(({ plan: p, todo: t }) => p ? (
            <li key={p.id} className="mc-todo">
              <span><strong>{p.task}</strong><small><CarbonLink as={Link} size="sm" to={`${to(machineOf(p))}?tab=maintenance`}>{machineOf(p).name}</CarbonLink> · {everyText(p.every)}</small></span>
              <Tag size="sm" type="purple" renderIcon={Tools}>Maintenance</Tag>
              <span className={progressOf(p).tone === 'late' ? 'mc-late' : ''}>{progressOf(p).due}</span>
              <span>{p.who ?? <span className="mc-quiet">Whoever has time</span>}</span>
              {canSet(machineOf(p), manager) ? <Button kind="tertiary" size="md" onClick={() => setDoing(p)}>Do it</Button> : <span />}
            </li>
          ) : t && (
            <li key={t.id} className="mc-todo"><span><strong>{t.title}</strong><small>3D printing</small></span><span /><span>{t.due}</span><span>{t.who ?? <span className="mc-quiet">Whoever has time</span>}</span><span /></li>
          ))}
        </ul>
      </div>
      {doing && <DoDialog plan={doing} onClose={() => setDoing(null)} />}
    </PageShell>
  );
}

/** What opens on a phone after scanning the label on the machine */
export function ScanPage() {
  const { id } = useParams();
  const { machines } = useStore();
  const [reporting, setReporting] = useState(false);
  const notify = useNotify();
  const m = machines.find((item) => item.id === id)!;
  return (
    <PageShell title="After scanning the label" width="wide" breadcrumbs={[{ label: 'Machines', to: '/workshop/machines' }, { label: m.name, to: to(m) }, { label: 'Phone' }]}>
      <div className="mc-phone">
        <Picture art={m.art} progress={m.now?.progress} size={200} />
        <h2>{m.name}</h2>
        <StateTag machine={m} />
        <Doing machine={m} />
        <Button onClick={() => setReporting(true)}>Report a problem</Button>
        {!m.place && m.use !== 'no' && <Button kind="tertiary" onClick={() => notify({ kind: 'info', title: 'The job form stays as it is' })}>New job</Button>}
        {m.tip && <p className="mc-tip">{m.tip}</p>}
        {m.helpers.some((h) => h.here) && <p><span className="mc-quiet">Ask</span> {m.helpers.filter((h) => h.here).map((h) => h.name).join(' or ')}</p>}
        <div className="mc-phone__problems"><h3>Already reported</h3><Problems machine={m} /></div>
      </div>
      {reporting && <ReportDialog machine={m} onClose={() => setReporting(false)} />}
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
        <Card title="Printer error codes"><p>The catalogue of error codes and its download move here from the “Printers” tab. The errors of one printer are in its history.</p></Card>
      </div>
    </PageShell>
  );
}

