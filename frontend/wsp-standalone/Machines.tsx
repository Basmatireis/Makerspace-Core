import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag, Link as CarbonLink } from '@carbon/react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { useNotify } from '../src/app/toasts';
import { PageSectionTabs } from '../src/features/machinelogbook/components/machineParts';
import { DeviceEditor } from './Devices';
import { useStore } from './store';

export function MachinesPage() {
  const { devices } = useStore();
  const navigate = useNavigate();
  const rows = devices.flatMap((device) => device.machines.map((name) => ({ name, device }))).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <PageShell title="Machines" width="wide" breadcrumbs={[{ label: 'Workshop' }, { label: 'Machines' }]}>
      <TableContainer>
        <Table aria-label="Machines">
          <TableHead><TableRow><TableHeader>Machine</TableHeader><TableHeader>Process</TableHeader><TableHeader>Website</TableHeader></TableRow></TableHead>
          <TableBody>
            {rows.map(({ name, device }) => (
              <TableRow key={name} className="wx-row" onClick={() => void navigate(`/workshop/machines/${encodeURIComponent(name)}`)}>
                <TableCell><CarbonLink as={Link} to={`/workshop/machines/${encodeURIComponent(name)}`}>{name}</CarbonLink></TableCell>
                <TableCell>{device.process}</TableCell>
                <TableCell><Tag size="sm" type={device.onWebsite ? 'green' : 'gray'}>{device.onWebsite ? device.name : 'Not shown'}</Tag></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </PageShell>
  );
}

export function MachinePage() {
  const { name = '' } = useParams();
  const { devices } = useStore();
  const notify = useNotify();
  const device = devices.find((item) => item.machines.includes(name));
  if (!device) return null;
  return (
    <PageShell
      title={name} width="wide" breadcrumbs={[{ label: 'Workshop' }, { label: 'Machines', to: '/workshop/machines' }, { label: name }]}
      tabs={<PageSectionTabs label="Machine sections" selected="website" sections={[{ id: 'overview', label: 'Overview' }, { id: 'jobs', label: 'Jobs' }, { id: 'website', label: 'Website' }]} onChange={(id) => id !== 'website' && notify({ kind: 'info', title: 'This tab stays as it is today' })} />}
    >
      <DeviceEditor key={device.id} loaded={device} embedded />
    </PageShell>
  );
}
