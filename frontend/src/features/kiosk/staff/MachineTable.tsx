import {
  Search,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableSelectRow,
  Tag,
} from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { MachineAvailability, TerminalStaffMachine } from '../../../api/generated/models';
import { kioskMachinesQuery } from './queries';

const availabilityTag: Record<MachineAvailability, { type: 'blue' | 'green' | 'warm-gray' | 'gray'; label: string }> = {
  in_use: { type: 'blue', label: 'Busy' },
  available: { type: 'green', label: 'Free' },
  maintenance: { type: 'warm-gray', label: 'Maintenance' },
  retired: { type: 'gray', label: 'Retired' },
};

/** Pick one machine: a search field (name or process) and a single-select table with large rows for touch. */
export function MachineTable({
  selectedId,
  onSelect,
}: {
  selectedId: string | null;
  onSelect: (machine: TerminalStaffMachine) => void;
}) {
  const machines = useQuery(kioskMachinesQuery());
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const rows = (machines.data?.items ?? []).filter(
    (machine) => !needle || `${machine.name} ${machine.processName}`.toLowerCase().includes(needle),
  );

  return (
    <div className="kiosk-staff-table">
      <Search
        id="kiosk-job-machine-search"
        size="lg"
        labelText="Search machines"
        placeholder="Search machine or process"
        autoComplete="off"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <TableContainer>
        <Table size="xl" aria-label="Machines">
          <TableHead>
            <TableRow>
              <TableHeader aria-label="Select" />
              <TableHeader>Machine</TableHeader>
              <TableHeader>Process</TableHeader>
              <TableHeader>Status</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {machines.isError && (
              <TableRow>
                <TableCell colSpan={4}>Machines could not be loaded.</TableCell>
              </TableRow>
            )}
            {machines.isSuccess && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={4}>No machine found.</TableCell>
              </TableRow>
            )}
            {rows.map((machine) => (
              <TableRow
                key={machine.id}
                isSelected={machine.id === selectedId}
                className="kiosk-staff-table__row"
                onClick={() => onSelect(machine)}
              >
                <TableSelectRow
                  radio
                  id={`kiosk-job-machine-${machine.id}`}
                  name="kiosk-job-machine"
                  checked={machine.id === selectedId}
                  ariaLabel={`Select ${machine.name}`}
                  onSelect={() => onSelect(machine)}
                />
                <TableCell>{machine.name}</TableCell>
                <TableCell>{machine.processName}</TableCell>
                <TableCell>
                  <Tag type={availabilityTag[machine.availability].type} size="sm">
                    {availabilityTag[machine.availability].label}
                  </Tag>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}
