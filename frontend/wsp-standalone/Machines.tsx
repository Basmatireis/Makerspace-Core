import { Link as CarbonLink, Select, SelectItem, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { useNotify } from '../src/app/toasts';
import { PageSectionTabs } from '../src/features/machinelogbook/components/machineParts';
import { devices } from './model';
import { Panel } from './parts';
import { useStore } from './store';

export function MachinesPage() {
  const { machines } = useStore();
  const navigate = useNavigate();
  return (
    <PageShell title="Machines" width="wide" breadcrumbs={[{ label: 'Workshop' }, { label: 'Machines' }]}>
      <TableContainer>
        <Table aria-label="Machines">
          <TableHead><TableRow><TableHeader>Machine</TableHeader><TableHeader>Process</TableHeader><TableHeader>State</TableHeader></TableRow></TableHead>
          <TableBody>
            {machines.map(({ name, process }) => (
              <TableRow key={name} className="wx-row" onClick={() => void navigate(`/workshop/machines/${encodeURIComponent(name)}`)}>
                <TableCell><CarbonLink as={Link} to={`/workshop/machines/${encodeURIComponent(name)}`}>{name}</CarbonLink></TableCell>
                <TableCell>{process}</TableCell>
                <TableCell><Tag size="sm" type="green">Available</Tag></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </PageShell>
  );
}

/** The one thing the website needs from a machine: which of its devices shows the state. */
export function MachinePage() {
  const { name = '' } = useParams();
  const { machines, set } = useStore();
  const notify = useNotify();
  const machine = machines.find((item) => item.name === name);
  if (!machine) return null;
  const same = machines.filter((item) => machine.device && item.device === machine.device);
  return (
    <PageShell
      title={name} width="wide" breadcrumbs={[{ label: 'Workshop' }, { label: 'Machines', to: '/workshop/machines' }, { label: name }]}
      tabs={<PageSectionTabs label="Machine sections" selected="overview" sections={[{ id: 'overview', label: 'Overview' }, { id: 'jobs', label: 'Jobs' }]} onChange={(id) => id !== 'overview' && notify({ kind: 'info', title: 'This tab stays as it is today' })} />}
    >
      <div className="wx-settings">
        <Panel title="Machine">
          <dl className="wx-facts">
            <dt>Process</dt><dd>{machine.process}</dd>
            <dt>State</dt><dd><Tag size="sm" type="green">Available</Tag></dd>
          </dl>
        </Panel>
        <Panel title="Website">
          <Select id="m-device" labelText="Shows its state at" value={machine.device} onChange={(event) => {
            const device = event.target.value;
            set((now) => ({ machines: now.machines.map((item) => (item.name === name ? { ...item, device } : item)) }));
            notify({ kind: 'success', title: 'Saved' });
          }}>
            <SelectItem value="" text="Not on the website" />
            {devices.map((device) => <SelectItem key={device.id} value={device.id} text={device.name} />)}
          </Select>
          {same.length > 0 && (
            <dl className="wx-facts">
              <dt>Visitors see</dt>
              <dd>{same.length > 1 ? `${same.length} von ${same.length} frei` : 'Frei'}</dd>
            </dl>
          )}
        </Panel>
      </div>
    </PageShell>
  );
}
