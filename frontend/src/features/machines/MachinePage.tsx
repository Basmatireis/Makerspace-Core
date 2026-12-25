import { Fragment, useState } from 'react';
import { Button } from '@carbon/react';
import { ArrowLeft } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { PrinterProfile } from '../../api/generated/models';
import { ApiError } from '../../api/http-client';
import { StackCard } from '../../app/components/CardList';
import { formatDate } from '../../app/dateTime';
import { PageShell } from '../../app/PageShell';
import { EmptyState } from '../../app/PageState';
import { PageSectionTabs, temperaturesText } from '../machinelogbook/components/machineParts';
import { isFdm } from '../machinelogbook/processConfig';
import { formatRelative } from '../machinelogbook/shared/format';
import { machineLogbookPaths } from '../machinelogbook/shared/paths';
import { QueryBoundary } from '../machinelogbook/shared/QueryBoundary';
import { useCan } from '../machinelogbook/shared/useCan';
import { useWebsiteRights } from '../website/model';
import { machinesQuery as websiteMachinesQuery } from '../website/queries';
import { Filament, useDetection } from './Filament';
import { MachineArt } from './MachineArt';
import { formatWholeHours, HoursDialog, MachineStatusDialog, ReportProblemDialog } from './MachineDialogs';
import type { MachineItem } from './machineModel';
import { MachineNow } from './MachineParts';
import { MachineSettings } from './MachineSettings';
import { Availability, MaintenanceTable } from './Maintenance';
import { machineHoursOptions, slotsOptions, useMachineItem, useMachineRights } from './queries';
import { MachineRuns } from './Runs';
import { MachineToDo } from './ToDo';

/** The hours of the machine: what was last read off it plus the runs since. */
function Hours({ item, onUpdate }: { item: MachineItem; onUpdate: () => void }) {
  const query = useQuery(machineHoursOptions(item.id));
  if (!query.data) return <dd>{query.isError ? 'Not available' : '…'}</dd>;
  const { hours, reading } = query.data;
  const since = reading ? Math.round(hours - reading.hours) : 0;
  return (
    <dd>
      {hours > 0 || reading ? formatWholeHours(hours) : 'Not known'}
      {item.canChange && (
        <button type="button" className="mc-textlink" aria-label="Update the hours" onClick={onUpdate}>
          Update
        </button>
      )}
      <span className="mc-help">
        {reading
          ? `${formatWholeHours(reading.hours)} read off on ${formatDate(reading.readAt)}${since > 0 ? `, ${formatWholeHours(since)} from runs since` : ''}`
          : hours > 0 && 'Only from runs in the app'}
      </span>
    </dd>
  );
}

/** In this order: what is it doing, what is in it, what has to be done. */
function Overview({
  item,
  now,
  profile,
  onReport,
}: {
  item: MachineItem;
  now: number;
  profile: PrinterProfile | undefined;
  onReport: () => void;
}) {
  const { readGroups } = useMachineRights();
  const [reading, setReading] = useState(false);
  const { connected, offline, detection } = useDetection(item);
  const heard = item.connector?.lastHeartbeatAt;
  const temperatures = detection && temperaturesText(detection);
  const facts = (
    [
      [
        'Printer',
        connected && (offline ? `Offline${heard ? `, last heard of ${formatRelative(heard)}` : ''}` : 'Online'),
      ],
      ['Temperature', temperatures],
    ] as const
  ).filter(([, value]) => value);
  return (
    <div className="mc-page">
      <section className="mc-band" aria-label="Status">
        <MachineArt art={item.art} size={96} />
        <MachineNow item={item} now={now} large />
        <div className="mc-band__side">
          <dl className="mc-facts">
            <dt>Hours</dt>
            <Hours item={item} onUpdate={() => setReading(true)} />
            {facts.map(([label, value]) => (
              <Fragment key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </Fragment>
            ))}
          </dl>
        </div>
      </section>
      {profile && (
        <StackCard title="Filament" className="mc-flush">
          <Filament item={item} profile={profile} />
        </StackCard>
      )}
      <StackCard
        title="To do"
        className={profile ? 'mc-first' : 'mc-full'}
        action={
          readGroups && (
            <Button kind="ghost" size="sm" onClick={onReport}>
              Report a problem
            </Button>
          )
        }
      >
        <MachineToDo item={item} />
      </StackCard>
      {reading && <HoursDialog item={item} onClose={() => setReading(false)} />}
    </div>
  );
}

type TabKey = 'overview' | 'runs' | 'maintenance' | 'settings';
const TAB_TEXT: Record<TabKey, string> = {
  overview: 'Overview',
  runs: 'Runs',
  maintenance: 'Maintenance',
  settings: 'Settings',
};

/** A machine's page at /workshop/machines/:machineId, its tabs as ?tab=runs, maintenance and settings. */
export function MachinePage() {
  const { machineId = '' } = useParams();
  const can = useCan();
  const { manageMachines, manageGroups } = useMachineRights();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<'status' | 'report' | null>(null);
  const { now, machine, item } = useMachineItem(machineId);
  const printer = useQuery(slotsOptions(machineId));
  // Who runs the website chooses there which device shows the machine, once the website has told its devices.
  const { canPublish } = useWebsiteRights();
  const website = useQuery({ ...websiteMachinesQuery(), enabled: canPublish });

  const breadcrumbs = [
    { label: 'Workshop', to: machineLogbookPaths.home() },
    { label: 'Machines', to: machineLogbookPaths.machines() },
  ];
  if (machine.isError && machine.error instanceof ApiError && machine.error.status === 404) {
    return (
      <PageShell title="Machine not found" breadcrumbs={breadcrumbs} width="wide">
        <EmptyState
          title="Machine not found"
          description="It may have been removed, or the link is wrong."
          action={
            <Button as={Link} to={machineLogbookPaths.machines()} kind="tertiary" renderIcon={ArrowLeft}>
              Back to machines
            </Button>
          }
        />
      </PageShell>
    );
  }
  // Without a printer profile the request fails, and asking again makes it pending again: only the first answer counts,
  // or the page would start over and lose what is being typed.
  if (!item || !printer.isFetched) {
    return (
      <PageShell title="Machine" breadcrumbs={breadcrumbs} width="wide">
        <QueryBoundary
          query={{ status: machine.isError ? 'error' : 'pending', data: undefined, refetch: machine.refetch }}
          errorMessage="The machine could not be loaded."
        >
          <></>
        </QueryBoundary>
      </PageShell>
    );
  }
  const tabs: TabKey[] = [
    'overview',
    ...(can('machine_jobs.read') ? (['runs'] as const) : []),
    'maintenance',
    ...(manageMachines || manageGroups || website.data?.devices.length ? (['settings'] as const) : []),
  ];
  // The tab with the runs used to list the jobs.
  const requested = params.get('tab') === 'jobs' ? 'runs' : params.get('tab');
  const tab = tabs.find((key) => key === requested) ?? 'overview';
  return (
    <PageShell
      key={item.id}
      title={item.name}
      width="wide"
      breadcrumbs={[...breadcrumbs, { label: item.name }]}
      actions={item.canChange && <Button onClick={() => setDialog('status')}>Change status</Button>}
      tabs={
        <PageSectionTabs
          label="Machine sections"
          selected={tab}
          sections={tabs.map((id) => ({ id, label: TAB_TEXT[id] }))}
          onChange={(id) => setParams(id === 'overview' ? {} : { tab: id }, { replace: true })}
        />
      }
    >
      {tab === 'overview' && (
        <Overview item={item} now={now} profile={printer.data} onReport={() => setDialog('report')} />
      )}
      {tab === 'runs' && <MachineRuns machineId={item.id} />}
      {tab === 'maintenance' && (
        <div className="mc-main">
          <Availability machineId={item.id} />
          <MaintenanceTable item={item} />
        </div>
      )}
      {tab === 'settings' && (
        <MachineSettings
          item={item}
          profile={printer.data}
          isPrinter={Boolean(printer.data) || isFdm(item.machine?.process)}
        />
      )}
      {dialog === 'status' && <MachineStatusDialog item={item} onClose={() => setDialog(null)} />}
      {dialog === 'report' && <ReportProblemDialog item={item} onClose={() => setDialog(null)} />}
    </PageShell>
  );
}
