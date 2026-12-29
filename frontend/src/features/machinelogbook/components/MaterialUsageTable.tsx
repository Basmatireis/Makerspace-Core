import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
} from '@carbon/react';
import type {
  MachineRun,
  MachineRunReportedUsageItem,
  MachineRunReportedUsageSegment,
} from '../../../api/generated/models';
import { RefLink } from '../../../app/RefLink';
import { openReportedLines, reportedLineName, reportedLineQuantity } from '../jobs/runLines';
import { unitText } from '../processConfig';
import { formatQuantity, formatTime } from '../shared/format';
import { ConfirmUnregisteredSpool } from './ConfirmUnregisteredSpool';
import { ColorSwatch } from './inventoryShared';
import { useCanConfirmSpools } from '../shared/useSpoolPermissions';
import { FromMachineTag, hasSegments } from '../shared/status';
import '../styles/inventory.scss';

/** The unregistered spool behind a reported line or part, else the slot it came from. */
function ReportedName({
  id,
  source,
  fallback,
}: {
  id: string;
  source: Pick<MachineRunReportedUsageItem, 'unregisteredSpool'>;
  fallback: string;
}) {
  if (!source.unregisteredSpool) return <span id={id}>{fallback}</span>;
  const { name, colorHex } = source.unregisteredSpool;
  return (
    <span className="inv-name" id={id}>
      <ColorSwatch hex={colorHex ? `#${colorHex}` : null} name="Reported colour" />
      {name}
    </span>
  );
}

/** "from layer 41", else the time the feed moved to the segment's spool. */
const startText = (segment: MachineRunReportedUsageSegment) =>
  segment.startLayer != null ? `from layer ${segment.startLayer}` : `from ${formatTime(segment.startedAt)}`;

/** A part whose quantity is known and whose spool only has to be confirmed. */
const spoolWaits = (segment: MachineRunReportedUsageSegment) =>
  segment.estimatedQuantityGrams != null && Boolean(segment.unregisteredSpool);

/**
 * Parts of reported lines whose quantity is unknown, or that neither a spool nor the recipient's own filament fed:
 * nothing booked them yet. A part that fed nothing needs nothing, and once staff corrected the run's usage by hand
 * that usage stands for the whole run.
 */
const openSegments = (run: MachineRun) =>
  run.usages.some((usage) => usage.staffCorrected)
    ? []
    : (run.reportedUsageItems ?? [])
        .filter(hasSegments)
        .flatMap((item) =>
          item.segments
            .filter(
              (segment) =>
                segment.estimatedQuantityGrams == null ||
                (Number(segment.estimatedQuantityGrams) > 0 && !segment.spoolId && !segment.customerFilament),
            )
            .map((segment) => ({ run, item, segment })),
        );

/**
 * The material of one or more runs in one table: booked usage and, below it, report lines the machine could not
 * assign to a material, each with "Map" when `onMap` is given, and the parts of a line fed by several spools that no
 * spool accounts for, with "Map" when `onMapSegment` is given. `showRun` adds the run column for a job.
 */
export function MaterialUsageTable({
  runs,
  showRun,
  description,
  onMap,
  onMapSegment,
}: {
  runs: MachineRun[];
  showRun: boolean;
  description: string;
  onMap?: (run: MachineRun, item: MachineRunReportedUsageItem) => void;
  onMapSegment?: (run: MachineRun, item: MachineRunReportedUsageItem, segment: MachineRunReportedUsageSegment) => void;
}) {
  const booked = runs.flatMap((run) => run.usages.map((usage) => ({ run, usage })));
  const open = runs.flatMap((run) => openReportedLines(run).map((item) => ({ run, item })));
  const segments = runs.flatMap(openSegments);
  const canConfirm = useCanConfirmSpools();
  const waiting =
    canConfirm &&
    (open.some(({ item }) => item.unregisteredSpool) || segments.some(({ segment }) => spoolWaits(segment)));
  const actions = waiting || (Boolean(onMap) && open.length > 0) || (Boolean(onMapSegment) && segments.length > 0);
  const columns = 3 + (showRun ? 1 : 0) + (actions ? 1 : 0);
  const runCell = (run: MachineRun) =>
    showRun && (
      <TableCell>
        <div className="mj-cell-stack">
          <RefLink kind="run" reference={run.displayId} id={run.id} />
          {run.usagesFromMachine && (
            <span>
              <FromMachineTag />
            </span>
          )}
        </div>
      </TableCell>
    );
  return (
    <TableContainer title="Material usage" description={description}>
      <Table size="md" aria-label="Material usage">
        <TableHead>
          <TableRow>
            <TableHeader>Material</TableHeader>
            {showRun && <TableHeader>Run</TableHeader>}
            <TableHeader>Source</TableHeader>
            <TableHeader>Quantity</TableHeader>
            {actions && (
              <TableHeader>
                <span className="cds--visually-hidden">Actions</span>
              </TableHeader>
            )}
          </TableRow>
        </TableHead>
        <TableBody>
          {booked.length === 0 && open.length === 0 && segments.length === 0 && (
            <TableRow>
              <TableCell colSpan={columns}>No material recorded.</TableCell>
            </TableRow>
          )}
          {booked.map(({ run, usage }) => (
            <TableRow key={`${run.id}-${usage.id}`}>
              <TableCell>
                <div className="mj-cell-stack">
                  <span>{usage.ownership === 'external' ? usage.label || usage.materialName : usage.materialName}</span>
                  <span className="mj-secondary">{usage.materialTypeName}</span>
                </div>
              </TableCell>
              {runCell(run)}
              <TableCell>
                {usage.ownership === 'external'
                  ? 'Recipient’s own (not charged)'
                  : usage.spoolDisplayId
                    ? `Spool ${usage.spoolDisplayId}${usage.spoolId ? '' : ' (deleted)'}`
                    : 'Makerspace stock'}
              </TableCell>
              <TableCell>
                {formatQuantity(usage.quantity)} {unitText(usage.unit)}{' '}
                {usage.quantityBasis === 'estimated' && (
                  <Tag type="outline" size="sm">
                    Estimated
                  </Tag>
                )}
              </TableCell>
              {actions && <TableCell />}
            </TableRow>
          ))}
          {open.map(({ run, item }) => {
            const grams = reportedLineQuantity(item);
            return (
              <TableRow key={`${run.id}-open-${item.reportRevision}-${item.lineNumber}`}>
                <TableCell>
                  <div className="mj-cell-stack">
                    <ReportedName
                      id={`reported-${run.id}-${item.lineNumber}`}
                      source={item}
                      fallback={reportedLineName(item)}
                    />
                    <span className="mj-secondary">
                      {item.unregisteredSpool ? `${reportedLineName(item)} · ` : ''}Reported by the machine
                    </span>
                  </div>
                </TableCell>
                {runCell(run)}
                <TableCell>
                  <Tag type={item.unregisteredSpool ? 'blue' : 'warm-gray'} size="sm">
                    {item.unregisteredSpool ? 'Spool not confirmed' : 'Not mapped'}
                  </Tag>
                </TableCell>
                <TableCell>{grams == null ? '—' : `${formatQuantity(grams)} g`}</TableCell>
                {actions && (
                  <TableCell>
                    <ConfirmUnregisteredSpool
                      id={item.unregisteredSpool?.id}
                      describedBy={`reported-${run.id}-${item.lineNumber}`}
                    />
                    {onMap && (
                      <Button
                        kind="ghost"
                        size="sm"
                        aria-label={`Map ${reportedLineName(item)}${showRun ? ` of ${run.displayId}` : ''}`}
                        onClick={() => onMap(run, item)}
                      >
                        Map
                      </Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            );
          })}
          {segments.map(({ run, item, segment }) => {
            const name = `${reportedLineName(item)} part ${segment.index + 1}`;
            return (
              <TableRow key={`${run.id}-segment-${item.reportRevision}-${item.lineNumber}-${segment.index}`}>
                <TableCell>
                  <div className="mj-cell-stack">
                    <ReportedName
                      id={`reported-${run.id}-${item.lineNumber}-${segment.index}`}
                      source={segment}
                      fallback={name}
                    />
                    <span className="mj-secondary">
                      {segment.unregisteredSpool ? `${name} · ` : ''}Reported by the machine · {startText(segment)}
                      {segment.split === 'progress' ? ' · estimated by progress' : ''}
                    </span>
                  </div>
                </TableCell>
                {runCell(run)}
                <TableCell>
                  <Tag type={spoolWaits(segment) ? 'blue' : 'red'} size="sm">
                    {segment.estimatedQuantityGrams == null
                      ? 'Quantity unknown'
                      : spoolWaits(segment)
                        ? 'Spool not confirmed'
                        : 'No spool'}
                  </Tag>
                </TableCell>
                <TableCell>
                  {segment.estimatedQuantityGrams == null ? '—' : `${formatQuantity(segment.estimatedQuantityGrams)} g`}
                </TableCell>
                {actions && (
                  <TableCell>
                    {spoolWaits(segment) && (
                      <ConfirmUnregisteredSpool
                        id={segment.unregisteredSpool?.id}
                        describedBy={`reported-${run.id}-${item.lineNumber}-${segment.index}`}
                      />
                    )}
                    {onMapSegment && (
                      <Button
                        kind="ghost"
                        size="sm"
                        aria-label={`Map ${name}${showRun ? ` of ${run.displayId}` : ''}`}
                        onClick={() => onMapSegment(run, item, segment)}
                      >
                        Map
                      </Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
