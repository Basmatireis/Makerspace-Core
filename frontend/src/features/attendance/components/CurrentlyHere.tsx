import {
  Button,
  DataTable,
  OverflowMenu,
  OverflowMenuItem,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableExpandedRow,
  TableExpandHeader,
  TableExpandRow,
  TableHead,
  TableHeader,
  TableRow,
  TableToolbar,
  TableToolbarContent,
  TableToolbarSearch,
  Tag,
} from '@carbon/react';
import { Download } from '@carbon/icons-react';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { getDownloadVisitFileUrl } from '../../../api/generated/attendance/attendance';
import type { Visit, VisitFile } from '../../../api/generated/models';
import { formatTime } from '../../../app/dateTime';
import { formatFileSize } from '../../../app/fileSize';
import { checkInMethodLabel } from '../presentation';

const headers = [
  { key: 'person', header: 'Person' },
  { key: 'since', header: 'Checked in' },
  { key: 'method', header: 'Via' },
  { key: 'files', header: 'Files' },
  { key: 'actions', header: '' },
];

export function CurrentlyHere({
  visits,
  canAssist,
  canCorrect,
  files,
  filesUnknown = false,
  onCheckOut,
  onVoid,
}: {
  visits: Visit[];
  /** The files of the visits, for people holding visit_files.read; without it there is no Files column. */
  files?: VisitFile[];
  /** The files are not loaded (yet, or the request failed): the column shows "—" instead of a count of 0. */
  filesUnknown?: boolean;
  canAssist: boolean;
  canCorrect: boolean;
  onCheckOut: (visit: Visit) => void;
  onVoid: (visit: Visit) => void;
}) {
  const [search, setSearch] = useState('');
  const hasActions = canAssist || canCorrect;
  const term = search.trim().toLowerCase();
  // The name and the check-in method label (the "Via" cell) both count.
  const matches = (name: string, method: string) =>
    `${name} ${checkInMethodLabel(method)}`.toLowerCase().includes(term);
  const shownVisits = [...visits]
    .sort((a, b) => b.checkedInAt.localeCompare(a.checkedInAt))
    .filter((visit) => matches(visit.displayName, visit.checkInMethod));
  const rows = [
    ...shownVisits.map((visit) => ({
      id: visit.id,
      person: visit.displayName,
      since: formatTime(visit.checkedInAt),
      method: checkInMethodLabel(visit.checkInMethod),
      files: '',
      actions: '',
    })),
  ];
  const filesOf = (visitId: string) => (files ?? []).filter((file) => file.visitId === visitId);
  const withFiles = files !== undefined;
  const description =
    files === undefined
      ? `${visits.length} checked in`
      : `${visits.length} checked in · uploaded files are deleted at check-out`;
  const visibleHeaders = headers.filter(
    (header) => (header.key !== 'actions' || hasActions) && (header.key !== 'files' || withFiles),
  );

  return (
    <DataTable rows={rows} headers={visibleHeaders}>
      {({ rows: tableRows, headers: tableHeaders, getTableProps, getHeaderProps, getRowProps }) => (
        <TableContainer title="Currently here" description={description}>
          <TableToolbar>
            <TableToolbarContent>
              <TableToolbarSearch
                persistent
                placeholder="Search by name or method"
                onChange={(event) => setSearch(typeof event === 'string' ? event : event.target.value)}
              />
            </TableToolbarContent>
          </TableToolbar>
          <Table {...getTableProps()}>
            <TableHead>
              <TableRow>
                {withFiles && <TableExpandHeader aria-label="Show files" />}
                {tableHeaders.map((header) => (
                  <TableHeader {...getHeaderProps({ header })} key={header.key}>
                    {header.header}
                  </TableHeader>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {tableRows.map((row) => {
                // DataTable renders its previous rows once more after a visit disappeared (checked out, voided).
                const visit = shownVisits.find((item) => item.id === row.id);
                if (!visit) return null;
                const name = visit.displayName;
                const visitFiles = filesOf(visit.id);
                const cells = row.cells.map((cell) => (
                  <TableCell
                    key={cell.id}
                    className={cell.info.header === 'actions' ? 'cds--table-column-menu' : undefined}
                  >
                    {cell.info.header === 'actions' ? (
                      canAssist || canCorrect ? (
                        <OverflowMenu size="sm" flipped iconDescription={`Actions for ${name}`}>
                          {canAssist && <OverflowMenuItem itemText="Check out" onClick={() => onCheckOut(visit)} />}
                          {canCorrect && (
                            <OverflowMenuItem
                              itemText="Void record"
                              isDelete
                              hasDivider={canAssist}
                              onClick={() => onVoid(visit)}
                            />
                          )}
                        </OverflowMenu>
                      ) : null
                    ) : cell.info.header === 'files' ? (
                      filesUnknown ? (
                        <Tag type="gray" size="md" title="Files could not be loaded">
                          <span aria-hidden="true">—</span>
                          <span className="cds--visually-hidden">Files unknown</span>
                        </Tag>
                      ) : (
                        <Tag type={visitFiles.length > 0 ? 'blue' : 'gray'} size="md">
                          {visitFiles.length}
                        </Tag>
                      )
                    ) : (
                      cell.value
                    )}
                  </TableCell>
                ));
                if (!withFiles)
                  return (
                    <TableRow {...getRowProps({ row })} key={row.id}>
                      {cells}
                    </TableRow>
                  );
                const { key, ...rowProps } = getRowProps({ row });
                return (
                  <VisitFilesRows
                    key={key}
                    rowProps={rowProps}
                    expanded={Boolean(row.isExpanded)}
                    name={name}
                    files={visitFiles}
                    filesUnknown={filesUnknown}
                    colSpan={tableHeaders.length + 1}
                  >
                    {cells}
                  </VisitFilesRows>
                );
              })}
            </TableBody>
          </Table>
          {rows.length === 0 && (
            <p className="attendance-empty">
              {visits.length === 0 ? 'Nobody is checked in.' : 'Nobody matches the search.'}
            </p>
          )}
        </TableContainer>
      )}
    </DataTable>
  );
}

/**
 * A visit row that expands to the files the person uploaded at the kiosk, each with Download. The download is a plain
 * link to the attachment, so even a large file streams to disk instead of being held in the page.
 */
function VisitFilesRows({
  rowProps,
  expanded,
  name,
  files,
  filesUnknown,
  colSpan,
  children,
}: {
  rowProps: Omit<ComponentProps<typeof TableExpandRow>, 'children'>;
  expanded: boolean;
  name: string;
  files: VisitFile[];
  filesUnknown: boolean;
  colSpan: number;
  children: ReactNode;
}) {
  return (
    <>
      <TableExpandRow {...rowProps} aria-label={`Show files of ${name}`}>
        {children}
      </TableExpandRow>
      {expanded && (
        <TableExpandedRow colSpan={colSpan}>
          {filesUnknown ? (
            <p className="attendance-files__empty">Files could not be loaded.</p>
          ) : files.length === 0 ? (
            <p className="attendance-files__empty">No files.</p>
          ) : (
            <ul className="attendance-files" aria-label={`Files of ${name}`}>
              {files.map((file) => (
                <li key={file.id} className="attendance-files__item">
                  <span className="attendance-files__name">{file.fileName}</span>
                  <span className="attendance-files__meta">
                    {formatFileSize(file.sizeBytes)} · {formatTime(file.uploadedAt)}
                  </span>
                  <Button kind="ghost" size="sm" renderIcon={Download} href={getDownloadVisitFileUrl(file.id)}>
                    Download
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </TableExpandedRow>
      )}
    </>
  );
}
