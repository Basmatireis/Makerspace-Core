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
import { useMemo, useState } from 'react';
import { jobMachines } from './mockData';
import { useProto } from './protoState';

const statusTag = {
  printing: { type: 'blue', label: 'Busy' },
  idle: { type: 'green', label: 'Free' },
  error: { type: 'red', label: 'Error' },
  offline: { type: 'gray', label: 'Offline' },
} as const;

/**
 * Pick one machine: a search field (name, process or room) and a single-select table with large rows for touch.
 * Selecting a row reports "Process · Machine".
 */
export function MachineTable({ selected, onSelect }: { selected: string | null; onSelect: (value: string) => void }) {
  const { machines } = useProto();
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return jobMachines
      .map((machine) => ({
        ...machine,
        value: `${machine.process} · ${machine.name}`,
        // Live status is known for the connected machines only.
        status: machines.find((item) => item.name === machine.name)?.status,
      }))
      .filter((row) => (needle ? `${row.name} ${row.process} ${row.location}`.toLowerCase().includes(needle) : true));
  }, [machines, query]);

  return (
    <div className="proto-persontable">
      <Search
        id="job-machine-search"
        size="lg"
        labelText="Search machines"
        placeholder="Search machine, process or room"
        value={query}
        onChange={(event) => setQuery(typeof event === 'string' ? event : event.target.value)}
      />
      <TableContainer>
        <Table size="xl" aria-label="Machines">
          <TableHead>
            <TableRow>
              <TableHeader aria-label="Select" />
              <TableHeader>Machine</TableHeader>
              <TableHeader>Process</TableHeader>
              <TableHeader>Room</TableHeader>
              <TableHeader>Status</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={5}>No machine found.</TableCell>
              </TableRow>
            )}
            {rows.map((row) => (
              <TableRow
                key={row.value}
                isSelected={row.value === selected}
                className="proto-persontable__row"
                onClick={() => onSelect(row.value)}
              >
                <TableSelectRow
                  radio
                  id={`job-machine-${row.name}`}
                  name="job-machine"
                  checked={row.value === selected}
                  ariaLabel={`Select ${row.name}`}
                  onSelect={() => onSelect(row.value)}
                />
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.process}</TableCell>
                <TableCell>{row.location}</TableCell>
                <TableCell>
                  {row.status && (
                    <Tag type={statusTag[row.status].type} size="sm">
                      {statusTag[row.status].label}
                    </Tag>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}
