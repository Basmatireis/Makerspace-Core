// PROTOTYPE: the whole dashboard with the app's own tiles. Only the pinboard differs between "Today" and "New".
import { useMemo, useState, type ReactNode } from 'react';
import { Button, ContentSwitcher, IconButton, Link as CarbonLink, Switch } from '@carbon/react';
import { Add, ArrowRight, Calendar, Pin, Tools, TrashCan, User, UserMultiple, WarningAltFilled } from '@carbon/icons-react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { formatDate } from '../src/app/dateTime';
import { PageShell } from '../src/app/PageShell';
import { useNotify } from '../src/app/toasts';
import { ProtectedRoute } from '../src/features/auth/auth';
import { BalanceTile } from '../src/features/dashboard/BalanceTile';
import EventOffers from '../src/features/dashboard/EventOffers';
import { NextUpTile } from '../src/features/dashboard/NextUpTile';
import { RecentJobsPanel, RecentOrdersPanel } from '../src/features/dashboard/RecentPanels';
import { MaterialStat, StatisticsSection } from '../src/features/dashboard/StatisticsSection';
import '../src/features/dashboard/dashboard.scss';
import '../src/features/dashboard/pinboard.scss';
import '../src/features/workinggroups/workinggroups.scss';
import DashboardPinboard from '../src/features/workinggroups/DashboardPinboard';
import { rangeLabel } from '../src/features/events/format';
import { at, dashboardClient, notes, personal, pinnedEvent } from './dashboardData';
import { ME, progressOf, stateOf } from './model';
import { Due, Rows, Status, Two } from './parts';
import { useStore } from './store';

type Line = { id: string; kind: ReactNode; text: ReactNode; sub?: ReactNode; from: string; when: ReactNode; to?: string; note?: boolean };
const Kind = ({ icon: Icon, children }: { icon: typeof Pin; children: string }) => <span className="mc-status"><Icon aria-hidden="true" />{children}</span>;

/** The pinboard as proposed: machines only when something is wrong with them, and each line leads to Workshop. */
function NewPinboard() {
  const { machines, plans } = useStore();
  const notify = useNotify();
  const navigate = useNavigate();
  const live = machines.filter((m) => !m.retired);
  const wrong = live.filter((m) => !['free', 'running'].includes(stateOf(m)));
  const page = (machine: string) => `/workshop/machines/${machine}`;
  const nameOf = (machine: string) => machines.find((m) => m.id === machine)?.name;
  const say = (title: string) => () => notify({ kind: 'info', title: `„${title}“ bleibt, wie es ist` });
  const attention: Line[] = wrong.map((m) => ({
    id: m.id, kind: <Status machine={m} />, text: <CarbonLink as={Link} to={page(m.id)}>{m.name}</CarbonLink>, sub: m.note ?? m.now?.overdue, from: m.group ?? 'No working group',
    when: m.until ? `Back around ${m.until}` : '', to: page(m.id),
  }));
  const yours: Line[] = [
    ...live.flatMap((m) => m.problems.filter((p) => p.owner === ME).map((p): Line => ({ id: p.id, kind: <Kind icon={WarningAltFilled}>Problem</Kind>, text: p.text, sub: m.name, from: m.group ?? '', when: `Reported ${p.at}`, to: page(m.id) }))),
    ...plans.filter((p) => p.who === ME && progressOf(p).tone !== 'ok').map((p): Line => ({ id: p.id, kind: <Kind icon={Tools}>Maintenance</Kind>, text: p.task, sub: nameOf(p.machine), from: machines.find((m) => m.id === p.machine)?.group ?? '', when: <Due plan={p} />, to: `${page(p.machine)}?tab=maintenance` })),
    { id: 'course', kind: <Kind icon={User}>To-do</Kind>, text: 'Prepare the soldering course', from: '3D printing', when: 'In 3 days', to: '/working-groups/tasks' },
  ];
  const pinned: Line[] = [
    { id: 'event', kind: <Kind icon={Calendar}>Event</Kind>, text: pinnedEvent.eventName, sub: pinnedEvent.location, from: 'Events', when: rangeLabel({ rangeStartsAt: at(20, 16), rangeEndsAt: at(20, 19) }), to: '/events' },
    ...notes.map((n): Line => ({ id: n.id, kind: <Kind icon={Pin}>Note</Kind>, text: n.text, from: n.author?.displayName ?? '', when: formatDate(n.createdAt), note: true })),
  ];
  return (
    <section className="db-pb mc-list mc-pb" aria-labelledby="pb-new">
      <header className="db-pb__head">
        <h2 id="pb-new" className="wg-card__title">Pinboard</h2>
        <div className="db-pb__actions">
          <Button as={Link} to="/working-groups/tasks" kind="ghost">All tickets</Button>
          <Button kind="tertiary" onClick={say('Write a ticket')}>Write a ticket</Button>
          <Button renderIcon={Add} onClick={say('Pin a note')}>Pin a note</Button>
        </div>
      </header>
      <Rows<Line> label="Pinboard" size="lg" groups={[{ title: 'For you', rows: yours }, { title: 'Machines that need attention', rows: attention }, { title: 'Pinned', rows: pinned }]} cols={[
        { header: 'Kind', className: 'mc-c-status', cell: (l) => l.kind },
        { header: 'Message', className: 'mc-c-name', cell: (l) => <Two sub={l.sub}>{l.text}</Two> },
        { header: 'From', className: 'mc-wide', cell: (l) => l.from },
        { header: 'When', className: 'mc-wide', cell: (l) => l.when },
        { header: 'Action', className: 'mc-c-open', cell: (l) => l.note
          ? <IconButton kind="ghost" size="sm" label="Remove note" align="left" onClick={say('Remove note')}><TrashCan /></IconButton>
          : l.to && <IconButton kind="ghost" size="sm" label="Open" align="left" onClick={() => void navigate(l.to!)}><ArrowRight /></IconButton> },
      ]} />
      <footer className="mc-pb__foot">
        <span>{live.filter((m) => !m.place && stateOf(m) === 'free').length} machines are free, {live.filter((m) => stateOf(m) === 'running').length} in use</span>
        <Button as={Link} to="/workshop/machines" kind="ghost" size="sm" renderIcon={ArrowRight}>All machines</Button>
      </footer>
    </section>
  );
}

function Tiles({ pinboard }: { pinboard: ReactNode }) {
  const [now] = useState(() => Date.now());
  const notify = useNotify();
  const pay = () => notify({ kind: 'info', title: 'Das Bezahlen bleibt, wie es ist' });
  return (
    <div className="db-grid">
      <StatisticsSection statistics={personal.statistics!} now={now} wide={<BalanceTile balance={personal.balance!} canPay canPayJobs hasPayable onPay={pay} />} />
      <div className="db-main">
        <div className="db-main__wide">{pinboard}</div>
        <div className="db-main__side">
          <NextUpTile items={personal.comingUp!} staffing={personal.staffing!} now={now} canSignUp canFindOpenDays canOpenEvents eventOffers={<EventOffers now={now} days={14} />} />
          <MaterialStat jobs={personal.statistics!.jobs!} />
          <RecentJobsPanel jobs={personal.recentJobs!} />
          <RecentOrdersPanel orders={personal.recentOrders!} payableIds={new Set([personal.recentOrders![0].id])} onPay={pay} />
        </div>
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { machines, plans, manager } = useStore();
  const [today, setToday] = useState(false);
  const client = useMemo(() => dashboardClient(machines, plans, manager), [machines, plans, manager]);
  return (
    <QueryClientProvider client={client}>
      <ProtectedRoute>
        <PageShell title={`Hello ${personal.person.firstName}`} width="wide" breadcrumbs={[{ label: 'Dashboard' }]} actions={<Button as={Link} to="/profile" kind="tertiary" renderIcon={UserMultiple}>My profile</Button>}>
          <div className="mc-mode">
            <ContentSwitcher size="sm" selectedIndex={today ? 0 : 1} onChange={({ name }) => setToday(name === 'today')}>
              <Switch name="today" text="Heute" />
              <Switch name="new" text="Neu" />
            </ContentSwitcher>
            <p>{today ? 'So sieht es heute aus: Der Zustand lässt sich im Pinboard und noch einmal in der Liste darunter setzen.' : 'Nur das Pinboard ändert sich. Alle anderen Kacheln bleiben.'}</p>
          </div>
          <Tiles pinboard={today ? <DashboardPinboard /> : <NewPinboard />} />
        </PageShell>
      </ProtectedRoute>
    </QueryClientProvider>
  );
}

/** Links that leave the prototype end here. */
export function StaysPage() {
  const navigate = useNavigate();
  return (
    <PageShell title="Diese Seite bleibt, wie sie ist" width="wide">
      <p className="mc-stays">Sie ist nicht Teil des Entwurfs.</p>
      <Button kind="tertiary" onClick={() => void navigate(-1)}>Zurück</Button>
    </PageShell>
  );
}
