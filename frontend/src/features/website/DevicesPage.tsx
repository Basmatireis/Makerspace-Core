import './styles.scss';
import {
  Button,
  Link as CarbonLink,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@carbon/react';
import { Add } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { PageShell } from '../../app/PageShell';
import { EmptyState } from '../../app/PageState';
import { useWebsiteRights } from './model';
import { QueryBoundary, StatusTag } from './parts';
import { websitePaths } from './paths';
import { devicesQuery } from './queries';

export function DevicesPage() {
  const navigate = useNavigate();
  const { canManage } = useWebsiteRights();
  const devices = useQuery(devicesQuery());
  const items = devices.data?.items ?? [];
  const machineNames = new Map(devices.data?.machines.map((machine) => [machine.id, machine.name]));
  const newButton = canManage ? (
    <Button as={Link} to={websitePaths.newDevice} renderIcon={Add}>
      New device
    </Button>
  ) : undefined;
  return (
    <PageShell title="Devices" width="wide" breadcrumbs={[{ label: 'Website' }]} actions={newButton}>
      <QueryBoundary query={devices} label="devices">
        {items.length === 0 ? (
          <EmptyState
            title="No devices yet"
            description="Describe a machine or workplace for the website. It can stand for several machines of the same kind."
            action={newButton}
          />
        ) : (
          <TableContainer>
            <Table aria-label="Devices">
              <TableHead>
                <TableRow>
                  <TableHeader>Name</TableHeader>
                  <TableHeader>Area</TableHeader>
                  <TableHeader>Status</TableHeader>
                  <TableHeader className="ws-hide-narrow">Machines</TableHeader>
                  <TableHeader className="ws-hide-narrow">Live state</TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((device) => (
                  <TableRow
                    key={device.id}
                    className="ws-row-link"
                    onClick={() => void navigate(websitePaths.device(device.id))}
                  >
                    <TableCell>
                      <CarbonLink
                        as={Link}
                        to={websitePaths.device(device.id)}
                        onClick={(event: React.MouseEvent) => event.stopPropagation()}
                      >
                        {device.name}
                      </CarbonLink>
                    </TableCell>
                    <TableCell>{device.category.de}</TableCell>
                    <TableCell>
                      <StatusTag
                        status={
                          device.published ? { label: 'Published', type: 'green' } : { label: 'Draft', type: 'gray' }
                        }
                      />
                    </TableCell>
                    <TableCell className="ws-hide-narrow">
                      {device.machineIds.map((id) => machineNames.get(id) ?? 'Retired machine').join(', ') || '—'}
                    </TableCell>
                    <TableCell className="ws-hide-narrow">
                      {device.showLive ? (device.onStartPage ? 'Shown, also on the home page' : 'Shown') : 'Hidden'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </QueryBoundary>
    </PageShell>
  );
}
