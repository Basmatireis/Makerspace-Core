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
import { directory, type Role } from './mockData';
import { useProto } from './protoState';

interface Row {
  id: string;
  name: string;
  role: Role;
  here: boolean;
}

/**
 * Pick one person from everyone with an account: a search field and a single-select table with large rows for touch.
 * With presentFirst, the people who are checked in lead the table (marked "Here"); otherwise it is alphabetical.
 */
export function PersonTable({
  id,
  title,
  selectedId,
  presentFirst = false,
  onSelect,
}: {
  id: string;
  title: string;
  selectedId: string | null;
  presentFirst?: boolean;
  onSelect: (personId: string, name: string) => void;
}) {
  const { people } = useProto();
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const all: Row[] = [
      ...people.map((person) => ({ id: person.id, name: person.name, role: person.role, here: true })),
      ...directory.map((person) => ({ ...person, here: false })),
    ];
    const needle = query.trim().toLowerCase();
    const matching = needle ? all.filter((row) => row.name.toLowerCase().includes(needle)) : all;
    return matching.sort(
      (a, b) => (presentFirst ? Number(b.here) - Number(a.here) : 0) || a.name.localeCompare(b.name),
    );
  }, [people, query, presentFirst]);

  return (
    <div className="proto-persontable">
      <h2 className="proto-persontable__title">{title}</h2>
      <Search
        id={`${id}-search`}
        size="lg"
        labelText={`Search ${title.toLowerCase()}`}
        placeholder="Search by name"
        value={query}
        onChange={(event) => setQuery(typeof event === 'string' ? event : event.target.value)}
      />
      <TableContainer>
        <Table size="xl" aria-label={title}>
          <TableHead>
            <TableRow>
              <TableHeader aria-label="Select" />
              <TableHeader>Name</TableHeader>
              <TableHeader>Role</TableHeader>
              <TableHeader>Status</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={4}>Nobody found.</TableCell>
              </TableRow>
            )}
            {rows.map((row) => (
              <TableRow
                key={row.id}
                isSelected={row.id === selectedId}
                className="proto-persontable__row"
                onClick={() => onSelect(row.id, row.name)}
              >
                <TableSelectRow
                  radio
                  id={`${id}-${row.id}`}
                  name={id}
                  checked={row.id === selectedId}
                  ariaLabel={`Select ${row.name}`}
                  onSelect={() => onSelect(row.id, row.name)}
                />
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.role}</TableCell>
                <TableCell>
                  {row.here && (
                    <Tag type="green" size="sm">
                      Here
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
