import { Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@carbon/react';
import { Document } from '@carbon/icons-react';
import { WarningNote } from '../../../app/components/WarningNote';
import { formatTime } from '../../../app/dateTime';
import { formatMoney } from '../../orders/formatting';
import { fileCount, stayLabel } from '../presentation';
import { isTeam, roleText, type Attendee } from '../today';
import { AttendeeAvatar } from './AttendeeAvatar';

export type AttendeeGroup = { title: string; rows: Attendee[] };

type Props = {
  groups: AttendeeGroup[];
  selectedId?: string;
  now: number;
  canAssist: boolean;
  /** The person whose check-in or check-out is being saved. */
  pendingId?: string;
  filesOf: (person: Attendee) => number;
  /** What the person still has to pay, as an amount; undefined when nothing is open or it is not visible. */
  openAmountOf: (person: Attendee) => string | undefined;
  onSelect: (person: Attendee) => void;
  onCheckIn: (person: Attendee) => void;
  onCheckOut: (person: Attendee) => void;
};

/** Everybody the page lists, in groups that share the columns. The name opens the details beside the list. */
export function AttendeeTable({
  groups,
  selectedId,
  now,
  canAssist,
  pendingId,
  filesOf,
  openAmountOf,
  onSelect,
  onCheckIn,
  onCheckOut,
}: Props) {
  return (
    <Table size="lg" className="attendance-table" aria-label="People">
      <TableHead>
        <TableRow>
          <TableHeader>Person</TableHeader>
          <TableHeader className="attendance-table__since">Here since</TableHeader>
          <TableHeader className="attendance-table__notes">To note</TableHeader>
          {canAssist && (
            <TableHeader className="attendance-table__action">
              <span className="cds--visually-hidden">Action</span>
            </TableHeader>
          )}
        </TableRow>
      </TableHead>
      {groups.map((group) => (
        <TableBody key={group.title}>
          <TableRow className="attendance-table__group">
            <th colSpan={canAssist ? 4 : 3} scope="rowgroup">
              {group.title}
              <span>{group.rows.length}</span>
            </th>
          </TableRow>
          {group.rows.map((person) => {
            const { visit } = person;
            const files = filesOf(person);
            const openAmount = openAmountOf(person);
            return (
              <TableRow
                key={person.personId}
                isSelected={selectedId === person.personId}
                onClick={() => onSelect(person)}
              >
                <TableCell>
                  <button
                    type="button"
                    className="attendance-person"
                    aria-current={selectedId === person.personId ? 'true' : undefined}
                    onClick={() => onSelect(person)}
                  >
                    <AttendeeAvatar person={person} />
                    <span>
                      <strong>{person.name}</strong>
                      <small>{[roleText(person), person.duty].filter(Boolean).join(', ')}</small>
                    </span>
                  </button>
                </TableCell>
                <TableCell className="attendance-table__since">
                  {visit ? (
                    <span className="attendance-lines">
                      {formatTime(visit.checkedInAt)}
                      <small>{stayLabel(visit.checkedInAt, now)}</small>
                    </span>
                  ) : (
                    !isTeam(person) && <span className="attendance-quiet">Not here</span>
                  )}
                </TableCell>
                <TableCell className="attendance-table__notes">
                  <span className="attendance-notes">
                    {visit?.labRulesOpen && <WarningNote>Lab Rules open</WarningNote>}
                    {openAmount && <WarningNote>{formatMoney(openAmount)} unpaid</WarningNote>}
                    {files > 0 && (
                      <span className="attendance-notes__files">
                        <Document aria-hidden="true" />
                        {fileCount(files)}
                      </span>
                    )}
                  </span>
                </TableCell>
                {canAssist && (
                  <TableCell className="attendance-table__action">
                    {/* The team need not check in, so only somebody who did gets a button. */}
                    {(visit || !isTeam(person)) && (
                      <Button
                        kind="ghost"
                        size="md"
                        disabled={pendingId === person.personId}
                        aria-label={`${visit ? 'Check out' : 'Check in'} ${person.name}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (visit) onCheckOut(person);
                          else onCheckIn(person);
                        }}
                      >
                        {visit ? 'Check out' : 'Check in'}
                      </Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      ))}
    </Table>
  );
}
