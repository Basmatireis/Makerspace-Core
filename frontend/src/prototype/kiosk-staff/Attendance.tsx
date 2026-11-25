import {
  Button,
  Column,
  DataTable,
  Grid,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableExpandHeader,
  TableExpandRow,
  TableExpandedRow,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
} from '@carbon/react';
import { Download } from '@carbon/icons-react';
import type { ComponentProps } from 'react';
import { formatSize } from './format';
import { useProto } from './protoState';

const headers = [
  { key: 'name', header: 'Name' },
  { key: 'since', header: 'Since' },
  { key: 'method', header: 'Method' },
  { key: 'files', header: 'Files' },
];

// Mock of the staff app page: what supervisors see of the people on site and the files they uploaded at the tablet.
export function Attendance() {
  const { people, files } = useProto();
  const rows = people.map((person) => ({
    id: person.id,
    name: person.name,
    since: person.since,
    method: person.method,
    files: String((files[person.id] ?? []).length),
  }));

  return (
    <Grid className="proto-attendance" fullWidth>
      <Column sm={4} md={8} lg={16}>
        <h1 className="proto-attendance__title">Attendance</h1>
        <DataTable rows={rows} headers={headers} size="lg">
          {({ rows: tableRows, headers: tableHeaders, getTableProps, getHeaderProps, getRowProps }) => (
            <TableContainer title="Currently here" description="People who are checked in right now.">
              <Table {...getTableProps()}>
                <TableHead>
                  <TableRow>
                    <TableExpandHeader aria-label="Expand row" />
                    {tableHeaders.map((header) => {
                      const { key, ...props } = getHeaderProps({ header });
                      return (
                        <TableHeader key={key} {...props}>
                          {header.header}
                        </TableHeader>
                      );
                    })}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {tableRows.map((row) => {
                    const list = files[row.id] ?? [];
                    const { key, ...rowProps } = getRowProps({ row });
                    return (
                      <FileRow key={key} rowProps={rowProps} row={row} list={list} colSpan={tableHeaders.length + 1} />
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </DataTable>
        <p className="cds--form__helper-text proto-attendance__note">Files are deleted automatically at check-out.</p>
      </Column>
    </Grid>
  );
}

function FileRow({
  rowProps,
  row,
  list,
  colSpan,
}: {
  rowProps: Omit<ComponentProps<typeof TableExpandRow>, 'children'>;
  row: { cells: Array<{ id: string; value: string; info: { header: string } }> };
  list: Array<{ id: string; name: string; size: number; at: string }>;
  colSpan: number;
}) {
  return (
    <>
      <TableExpandRow {...rowProps}>
        {row.cells.map((cell) => (
          <TableCell key={cell.id}>
            {cell.info.header === 'files' ? (
              <Tag type={list.length > 0 ? 'blue' : 'gray'} size="md">
                {list.length}
              </Tag>
            ) : (
              cell.value
            )}
          </TableCell>
        ))}
      </TableExpandRow>
      <TableExpandedRow colSpan={colSpan}>
        {list.length === 0 ? (
          <p>No files.</p>
        ) : (
          <div className="proto-attendance__files">
            {list.map((file) => (
              <div key={file.id} className="proto-attendance__file">
                <span>{file.name}</span>
                <span className="proto-files__meta">
                  {formatSize(file.size)} · {file.at}
                </span>
                <Button kind="ghost" size="sm" renderIcon={Download}>
                  Download
                </Button>
              </div>
            ))}
            <Button kind="tertiary" size="sm" renderIcon={Download}>
              Download all (.zip)
            </Button>
          </div>
        )}
      </TableExpandedRow>
    </>
  );
}
