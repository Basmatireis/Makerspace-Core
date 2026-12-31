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
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { TerminalStaffPersonPurpose, TerminalStaffPersonRef } from '../../../api/generated/models';
import { formatDate, formatTime } from '../../../app/dateTime';
import { useDebouncedValue } from '../../events/useDebouncedValue';
import { PersonPhoto } from '../../users/PersonPhoto';
import { kioskPeopleQuery } from './queries';

/** The shortest search that also finds people who are not checked in (the server enforces it too). */
const searchAllFrom = 3;

/**
 * Pick one person: the people checked in lead (marked "Here since"); everyone else appears only after typing at least
 * three letters. A single-select table with large rows for touch. The picture and the time tell equal names apart; e-mail
 * addresses never show on a kiosk.
 */
export function PersonTable({
  id,
  title,
  purpose,
  selectedId,
  onSelect,
}: {
  id: string;
  title: string;
  purpose: TerminalStaffPersonPurpose;
  selectedId: string | null;
  onSelect: (person: TerminalStaffPersonRef) => void;
}) {
  const [query, setQuery] = useState('');
  const debounced = useDebouncedValue(query.trim(), 250);
  const serverSearch = debounced.length >= searchAllFrom ? debounced : '';
  const people = useQuery({ ...kioskPeopleQuery(purpose, serverSearch), placeholderData: keepPreviousData });
  const needle = query.trim().toLowerCase();
  // Shorter searches narrow the people who are here without asking the server.
  const rows = (people.data?.items ?? []).filter(
    (person) => !needle || person.displayName.toLowerCase().includes(needle),
  );

  return (
    <div className="kiosk-staff-table">
      <Search
        id={`${id}-search`}
        size="lg"
        labelText={`Search ${title.toLowerCase()}`}
        placeholder="Search by name"
        autoComplete="off"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <TableContainer>
        <Table size="xl" aria-label={title}>
          <TableHead>
            <TableRow>
              <TableHeader aria-label="Select" />
              <TableHeader>Name</TableHeader>
              <TableHeader>Status</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {people.isError && (
              <TableRow>
                <TableCell colSpan={3}>People could not be loaded.</TableCell>
              </TableRow>
            )}
            {people.isSuccess && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={3}>
                  {needle.length >= searchAllFrom ? 'Nobody found.' : 'Nobody here matches. Type at least 3 letters.'}
                </TableCell>
              </TableRow>
            )}
            {rows.map((person) => {
              const select = () => onSelect({ personId: person.personId, displayName: person.displayName });
              return (
                <TableRow
                  key={person.personId}
                  isSelected={person.personId === selectedId}
                  className="kiosk-staff-table__row"
                  onClick={select}
                >
                  <TableSelectRow
                    radio
                    id={`${id}-${person.personId}`}
                    name={id}
                    checked={person.personId === selectedId}
                    ariaLabel={`Select ${person.displayName}`}
                    onSelect={select}
                  />
                  <TableCell>
                    <span className="kiosk-staff-table__person">
                      <PersonPhoto person={person} personId={person.personId} />
                      {person.displayName}
                    </span>
                  </TableCell>
                  <TableCell>
                    {person.checkedInAt ? (
                      <Tag type="green" size="md">
                        Here since {formatTime(person.checkedInAt)}
                      </Tag>
                    ) : (
                      person.lastVisitOn && `Last here on ${formatDate(person.lastVisitOn)}`
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      <p className="cds--form__helper-text">
        People who are checked in are listed; type at least 3 letters to find anyone else.
      </p>
    </div>
  );
}
