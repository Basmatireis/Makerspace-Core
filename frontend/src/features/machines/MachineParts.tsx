import type { MouseEvent, ReactNode } from 'react';
import {
  Button,
  Link as CarbonLink,
  Modal,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@carbon/react';
import {
  CheckmarkFilled,
  CircleDash,
  ErrorFilled,
  InProgress,
  Tools,
  UnknownFilled,
  WarningAltFilled,
  WarningFilled,
} from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { MaintenancePlan } from '../../api/generated/models';
import { endMachineRun } from '../../api/generated/machine-runs/machine-runs';
import { formatDateTime, formatTime } from '../../app/dateTime';
import { useNotify } from '../../app/toasts';
import { runsQuery } from '../machinelogbook/queries';
import { machineLogbookPaths } from '../machinelogbook/shared/paths';
import { currentItemName } from '../machinelogbook/shared/status';
import { useCan } from '../machinelogbook/shared/useCan';
import { backAround } from '../workinggroups/statusModel';
import { MachineArt } from './MachineArt';
import { Overlay } from './Overlay';
import { dueText, idleText, stateText, timeLeft, type MachineItem, type MachineState } from './machineModel';
import { useMachineMutation, usePlans } from './queries';
import './machines.scss';

// Status ----------------------------------------------------------------------------

const STATE_ICON: Record<MachineState, typeof Tools> = {
  free: CheckmarkFilled,
  running: InProgress,
  limited: WarningAltFilled,
  maintenance: Tools,
  out_of_order: ErrorFilled,
  check: UnknownFilled,
  retired: CircleDash,
};

/** The status as Carbon shows it in tables: a coloured icon and the word in the normal text colour. */
export function MachineStatus({ item, size = 16 }: { item: Pick<MachineItem, 'kind' | 'state'>; size?: 16 | 24 }) {
  const Icon = STATE_ICON[item.state];
  return (
    <span className={`mc-status mc-status--${item.state}`}>
      <Icon size={size} aria-hidden="true" />
      {stateText(item)}
    </span>
  );
}

/** A thin bar in a table row or a line of text; Carbon's ProgressBar brings its own label and height. */
export function Bar({ percent, tone, label }: { percent: number; tone?: 'soon' | 'late'; label: string }) {
  const value = Math.round(Math.max(0, Math.min(100, percent)));
  return (
    <span
      className={tone ? `mc-bar mc-bar--${tone}` : 'mc-bar'}
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i style={{ inlineSize: `${value}%` }} />
    </span>
  );
}

/** The printer went silent before its print ended: whoever stands in front of it says that it is over. */
function StillRunning({ item }: { item: MachineItem }) {
  const can = useCan();
  const notify = useNotify();
  const current = item.current!;
  const runs = useQuery({
    ...runsQuery({ machineId: item.id, state: ['running'], source: 'recorded', pageSize: 5 }),
    enabled: can('machine_jobs.edit'),
  });
  const run = runs.data?.items.find((entry) => entry.id === current.id || entry.job?.id === current.id);
  const end = useMachineMutation(() => endMachineRun(run!.id, { expectedVersion: run!.version }));
  return (
    <>
      <p>
        “{currentItemName(current)}” should have ended {current.endsAt ? `on ${formatDateTime(current.endsAt)}` : ''}.
        The printer has not reported since.
      </p>
      {run && (
        <div className="mc-buttons">
          <Button
            size="md"
            kind="tertiary"
            disabled={end.isPending}
            onClick={() =>
              end.mutate(undefined, {
                onSuccess: () =>
                  notify({ kind: 'success', title: 'Print ended', subtitle: `${item.name} is free again` }),
                onError: () =>
                  notify({
                    kind: 'error',
                    title: 'Print not ended',
                    subtitle: 'The printer may be reporting again. Look at its status and try again.',
                  }),
              })
            }
          >
            It has ended
          </Button>
        </div>
      )}
    </>
  );
}

function CurrentJob({ item, now }: { item: MachineItem; now: number }) {
  const current = item.current!;
  const name = currentItemName(current);
  const left = timeLeft(current.endsAt, now);
  return (
    <div className="mc-job">
      <div className="mc-between">
        <CarbonLink
          as={Link}
          to={current.kind === 'run' ? machineLogbookPaths.run(current.id) : machineLogbookPaths.job(current.id)}
        >
          {name}
        </CarbonLink>
        {item.progress !== undefined && <span>{item.progress} %</span>}
      </div>
      {item.progress !== undefined && <Bar percent={item.progress} label={`${name}, progress`} />}
      {left && (
        <p className="mc-help">
          {left}, ends {formatTime(current.endsAt!)}
        </p>
      )}
    </div>
  );
}

/** Status, reason and the running job: the first thing in the panel and on the page. */
export function MachineNow({ item, now, large }: { item: MachineItem; now: number; large?: boolean }) {
  const working = usePlans().find((plan) => plan.machineId === item.id && plan.working && plan.blocksUse)?.working;
  const { state, condition, changedBy } = item;
  const held = condition.status !== 'ok' && state !== 'retired';
  const until = backAround(condition.until);
  const facts = [
    until && `${until.charAt(0).toUpperCase()}${until.slice(1)}.`,
    changedBy && `Set by ${changedBy.displayName}.`,
  ].filter(Boolean);
  return (
    <div className={large ? 'mc-now mc-now--large' : 'mc-now'}>
      <h3>
        <MachineStatus item={item} size={large ? 24 : 16} />
      </h3>
      {held && condition.note && <p>{condition.note}</p>}
      {working?.person && <p>{working.person.displayName} is working on it.</p>}
      {held && !working && facts.length > 0 && <p className="mc-help">{facts.join(' ')}</p>}
      {state === 'check' && item.current && <StillRunning item={item} />}
      {state === 'running' && item.current && <CurrentJob item={item} now={now} />}
      {state === 'free' && item.kind === 'machine' && <p className="mc-help">{idleText(item)}</p>}
      {state === 'retired' && <p className="mc-help">It takes no jobs.</p>}
    </div>
  );
}

// Tables ----------------------------------------------------------------------------

export type RowColumn<T> = {
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  /** The header is there for screen readers only. */
  hiddenHeader?: boolean;
};

/** A Carbon table with optional group rows, set apart on the ground of the page; a click selects the row. */
export function GroupedTable<T extends { id: string }>({
  label,
  columns,
  groups,
  selected,
  onSelect,
  empty,
  size = 'xl',
}: {
  label: string;
  columns: RowColumn<T>[];
  groups: { title?: string; rows: T[] }[];
  selected?: string;
  /** Mouse convenience; the row must also hold a control that does the same. */
  onSelect?: (row: T) => void;
  empty?: string;
  size?: 'md' | 'lg' | 'xl';
}) {
  const filled = groups.filter((group) => group.rows.length > 0);
  if (filled.length === 0) return <p className="mc-empty">{empty}</p>;
  return (
    <Table size={size} aria-label={label} className="mc-table">
      <TableHead>
        <TableRow>
          {columns.map((column) => (
            <TableHeader key={column.header} className={column.className}>
              {column.hiddenHeader ? <span className="cds--visually-hidden">{column.header}</span> : column.header}
            </TableHeader>
          ))}
        </TableRow>
      </TableHead>
      {filled.map((group, index) => (
        <TableBody key={group.title ?? index}>
          {group.title && (
            <TableRow className="mc-group">
              <th scope="rowgroup" colSpan={columns.length}>
                {group.title}
                <span>{group.rows.length}</span>
              </th>
            </TableRow>
          )}
          {group.rows.map((row) => (
            <TableRow
              key={row.id}
              isSelected={selected === row.id}
              aria-current={selected === row.id || undefined}
              className={onSelect && 'mc-pick'}
              onClick={
                onSelect &&
                ((event: MouseEvent<HTMLElement>) => {
                  if (!(event.target as HTMLElement).closest('a, button, input, label')) onSelect(row);
                })
              }
            >
              {columns.map((column) => (
                <TableCell key={column.header} className={column.className}>
                  {column.cell(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      ))}
    </Table>
  );
}

/** Two lines of a cell: the main one and a quieter one. */
export const TwoLines = ({ children, sub }: { children: ReactNode; sub?: ReactNode }) => (
  <span className="mc-lines">
    <span>{children}</span>
    {sub && <span className="mc-help">{sub}</span>}
  </span>
);

/** Late, soon or later: an icon only when somebody has to act. */
export function DueStatus({ plan }: { plan: Pick<MaintenancePlan, 'due'> }) {
  const { state } = plan.due;
  return (
    <span className={`mc-status mc-status--${state === 'late' ? 'late' : state === 'soon' ? 'limited' : 'none'}`}>
      {state === 'late' && <WarningFilled aria-hidden="true" />}
      {state === 'soon' && <WarningAltFilled aria-hidden="true" />}
      {dueText(plan)}
    </span>
  );
}

/** The head of a detail panel: drawing, name and one line about it. */
export const PanelTitle = ({
  art,
  title,
  children,
}: {
  art: MachineItem['art'];
  title: string;
  children: ReactNode;
}) => (
  <header className="mc-panel__head">
    <MachineArt art={art} size={48} />
    <div>
      <h2 title={title}>{title}</h2>
      <p>{children}</p>
    </div>
  </header>
);

/** The detail panel in a dialog, for windows without room for it beside the list. */
export const PanelDialog = ({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) => (
  <Overlay>
    <Modal open passiveModal size="sm" modalHeading="" aria-label={title} onRequestClose={onClose}>
      {children}
    </Modal>
  </Overlay>
);
