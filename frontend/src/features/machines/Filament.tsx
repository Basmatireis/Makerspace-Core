import type { CSSProperties, ReactNode } from 'react';
import { Button, Link as CarbonLink, OverflowMenu, OverflowMenuItem } from '@carbon/react';
import { WarningAltFilled } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { FilamentSpool, PrinterProfile } from '../../api/generated/models';
import { useNotify } from '../../app/toasts';
import { useFilamentChangeToasts } from '../machinelogbook/components/filamentChanges';
import { ColorSwatch, formatGrams } from '../machinelogbook/components/inventoryShared';
import { LOW_PERCENT, remainingOf, spoolPercent, trayIdentifier } from '../machinelogbook/components/spoolShared';
import { nozzleIndexLabel } from '../machinelogbook/printerSetup';
import { spoolsQuery } from '../machinelogbook/queries';
import { inventorySelectionPath } from '../machinelogbook/shared/paths';
import { useCan } from '../machinelogbook/shared/useCan';
import { allSpoolsQuery } from '../machinelogbook/spoolData';
import { useSlotSteps } from '../machinelogbook/spools/SlotSteps';
import { Level, ReadsRow, RowAlert, SlotBars, SpoolAmount } from '../machinelogbook/spools/SpoolLevel';
import { spoolProblem } from '../machinelogbook/spools/spoolProblem';
import { reportedPercent } from '../machinelogbook/spools/usePrinterSlots';
import {
  isLoaded,
  isTaken,
  readingOf,
  readingText,
  slotRows,
  trayColor,
  trayName,
  type Reading,
  type SlotRow,
} from './filamentModel';
import type { MachineItem } from './machineModel';
import { GroupedTable } from './MachineParts';
import { useDetection } from './queries';
import '../machinelogbook/styles/inventory.scss';

const REFRESH_MS = 10_000;

/** What a slot holds when it is not a spool from stock. */
const customerName = ({ slot }: SlotRow) =>
  [slot.customerMaterialTypeName, slot.customerColorName].filter(Boolean).join(' ') || 'Own filament';

/** The slots of a printer with what it reads in them and the spools mounted there. */
function useSlots(item: MachineItem, profile: PrinterProfile) {
  const { detection } = useDetection(item);
  const mounted = useQuery({
    ...spoolsQuery({ mounted: true, pageSize: 100 }),
    enabled: useCan()('inventory.read') && profile.slots.some((slot) => slot.spoolId),
    refetchInterval: REFRESH_MS,
  });
  const rows = slotRows(profile, detection, mounted.data?.items ?? []);
  const units = new Set(rows.map((row) => row.unit.id)).size;
  return {
    detection,
    rows,
    units,
    where: (row: SlotRow) => (units > 1 ? `${row.unit.name}, ${row.slot.name}` : row.slot.name),
  };
}

/** The read-only list of the panel beside the machine list. */
export function FilamentSummary({ item, profile }: { item: MachineItem; profile: PrinterProfile }) {
  const { rows, where } = useSlots(item, profile);
  if (rows.length === 0) return <p className="mc-quiet mc-pad">No slots are set up yet.</p>;
  return (
    <ul className="mc-slots">
      {rows.map((row) => {
        const { slot, spool, tray } = row;
        const reading = readingOf(row, undefined);
        const loose = !isTaken(slot) && isLoaded(tray) ? tray : null;
        const name = loose ? trayName(loose) : (spool?.materialName ?? slot.spoolDisplayId ?? customerName(row));
        return (
          <li key={row.id}>
            <span className="mc-quiet">{where(row)}</span>
            {isTaken(slot) || loose ? (
              <span className="mc-filament">
                <ColorSwatch hex={loose ? trayColor(loose) : spool?.colorHex} name={name} />
                <span className="mc-lines">
                  <span>{name}</span>
                  {loose && <span className="mc-help">Not mounted</span>}
                  {spool && reading && (
                    <span className="mc-status mc-status--limited mc-status--small">
                      <WarningAltFilled aria-hidden="true" />
                      {readingText(reading)}
                    </span>
                  )}
                </span>
              </span>
            ) : (
              <span className="mc-quiet">Empty</span>
            )}
            {spool && (
              <span className="mc-grams">
                {spoolPercent(spool) < LOW_PERCENT && <WarningAltFilled aria-label="Nearly empty" />}
                {formatGrams(remainingOf(spool))}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The second line of a row: how full the printer says the slot is. */
function Reported({ percent }: { percent: number | undefined }) {
  if (percent === undefined) return null;
  const text = `Printer reports ${percent} %`;
  return (
    <span
      className="inv-reported"
      style={{ '--inv-share': percent / 100 } as CSSProperties}
      role="img"
      aria-label={text}
      title={text}
    />
  );
}

/** Explains the two lines, where a printer reports how full its slots are. */
export function FilamentLegend({ item, profile }: { item: MachineItem; profile: PrinterProfile }) {
  const { rows } = useSlots(item, profile);
  if (!rows.some((row) => reportedPercent(row) !== undefined)) return null;
  return (
    <span className="inv-legend">
      <span>
        <i aria-hidden="true" />
        Our stock
      </span>
      <span>
        <i className="is-reported" aria-hidden="true" />
        Printer reports
      </span>
    </span>
  );
}

/** Left, on the colour of the filament; where the printer reads something else, that stands below in the same columns. */
function Left({ row, reading, unregistered }: { row: SlotRow; reading: Reading | null; unregistered: boolean }) {
  const percent = reportedPercent(row);
  if (unregistered && reading) {
    const amount = (
      <span className="inv-left inv-left--reported">
        {percent !== undefined && (
          <>
            <span>{percent} %</span>
            <small>reported</small>
          </>
        )}
      </span>
    );
    return (
      <>
        {amount}
        <Level hex={reading.hex} percent={percent ?? 100}>
          {amount}
        </Level>
        <Reported percent={percent} />
      </>
    );
  }
  const reported = <Reported percent={percent} />;
  return (
    <>
      {row.spool && <SpoolAmount spool={row.spool} />}
      {reading ? <ReadsRow reading={reading}>{reported}</ReadsRow> : row.spool && reported}
    </>
  );
}

function Name({ row, reading, onRegister }: { row: SlotRow; reading: Reading | null; onRegister?: () => void }) {
  const { slot, spool } = row;
  const lines = (main: ReactNode, sub?: ReactNode) => (
    <span className="inv-double">
      {main}
      {sub && <small>{sub}</small>}
    </span>
  );
  if (slot.spoolId)
    return lines(
      <CarbonLink as={Link} to={inventorySelectionPath('spools', slot.spoolId)}>
        {spool?.materialName ?? slot.spoolDisplayId ?? 'Open spool'}
      </CarbonLink>,
      spool?.displayId,
    );
  if (isTaken(slot)) return lines(<span>{customerName(row)}</span>, 'Customer filament, not from stock');
  if (reading?.how === 'tag')
    return lines(
      onRegister ? (
        <button type="button" className="mj-link-button cds--link" onClick={onRegister}>
          {reading.name}
        </button>
      ) : (
        <span>{reading.name}</span>
      ),
      `Not registered yet · tag ${trayIdentifier(reading.tray)?.value ?? ''}`,
    );
  return <span className="inv-empty">{slot.status === 'available' ? 'Empty' : 'Unavailable'}</span>;
}

/**
 * The slots of a printer in the look of the spool list: what is left on its colour, the level that the printer reports
 * as a second line, and the usual next step of each slot at the end.
 */
export function Filament({ item, profile }: { item: MachineItem; profile: PrinterProfile }) {
  const can = useCan();
  const notify = useNotify();
  const steps = useSlotSteps();
  const { detection, rows, units, where } = useSlots(item, profile);
  useFilamentChangeToasts(item.id, detection, profile, notify);
  const spools = useQuery({
    ...allSpoolsQuery({ lifecycle: 'active' }),
    enabled: can('inventory.read') && rows.some(({ tray }) => isLoaded(tray)),
    refetchInterval: REFRESH_MS * 3,
  });
  if (rows.length === 0) return <p className="mc-quiet mc-pad">No slots are set up yet.</p>;

  const canUnmount = can('printer_slots.assign');
  const readingFor = (row: SlotRow) => readingOf(row, spools.data);
  const placeOf = (row: SlotRow) => ({ row, label: `${item.name}, ${where(row)}` });

  const actionsOf = (row: SlotRow, reading: Reading | null) => {
    const { slot, spool } = row;
    const place = placeOf(row);
    const taken = isTaken(slot);
    const mayMount = steps.mayMount && slot.status === 'available';
    const step = reading && steps.may(reading) && (taken || slot.status === 'available') ? reading : null;
    const list: { text: string; run: () => void; of?: FilamentSpool }[] = [];
    if (step) list.push({ text: step.step, run: () => steps.run(place, step), of: step.own });
    if (taken && canUnmount && step?.how !== 'empty') list.push({ text: 'Unmount', run: () => steps.unmount(place) });
    if (mayMount && step?.how !== 'none')
      list.push({
        text: taken ? 'Change spool' : step ? 'Mount another spool' : 'Mount',
        run: () => steps.change(place),
      });
    if (spool && steps.mayWeigh) list.push({ text: 'Weigh', run: () => steps.weigh(place) });
    if (!taken && canUnmount && slot.status === 'available')
      list.push({ text: 'Customer filament', run: () => steps.customer(place) });
    return { step, list };
  };

  const groups =
    units > 1
      ? [...new Set(rows.map((row) => row.unit))].map((unit) => ({
          title:
            profile.nozzleCount > 1
              ? `${unit.name}, ${nozzleIndexLabel(unit.nozzleIndex, profile.nozzleCount).toLowerCase()}`
              : unit.name,
          rows: rows.filter((row) => row.unit.id === unit.id),
        }))
      : [{ rows }];
  return (
    <div className="inv-printer">
      <GroupedTable<SlotRow>
        size="lg"
        label="Filament"
        groups={groups}
        columns={[
          {
            header: 'Left',
            className: 'inv-amount',
            cell: (row) => {
              const reading = readingFor(row);
              return <Left row={row} reading={reading} unregistered={!isTaken(row.slot) && reading?.how === 'tag'} />;
            },
          },
          {
            header: 'Name',
            className: 'inv-named',
            cell: (row) => {
              const reading = readingFor(row);
              return (
                <Name
                  row={row}
                  reading={reading}
                  onRegister={reading && steps.may(reading) ? () => steps.register(placeOf(row)) : undefined}
                />
              );
            },
          },
          {
            header: 'Slot',
            className: 'inv-where',
            cell: (row) => <SlotBars rows={rows} row={row} label={row.slot.name} />,
          },
          {
            header: 'Warning',
            hiddenHeader: true,
            className: 'inv-alert-col',
            cell: (row) => {
              const reading = readingFor(row);
              return (
                <RowAlert
                  text={
                    row.spool
                      ? spoolProblem(row.spool, reading)
                      : reading?.how === 'tag'
                        ? 'Not registered yet'
                        : reading && readingText(reading)
                  }
                />
              );
            },
          },
          {
            header: 'Actions',
            hiddenHeader: true,
            className: 'mc-c-slotact',
            cell: (row) => {
              const { step, list } = actionsOf(row, readingFor(row));
              if (list.length === 0) return null;
              const [main] = list;
              const more = `More for ${where(row)}`;
              // A step that corrects what is mounted stands out; a tag that fits is only worth linking.
              const urgent = row.spool && step && step.how !== 'link';
              return (
                <span className="mc-slotact">
                  <Button
                    kind={urgent ? 'danger--ghost' : 'ghost'}
                    className={step ? 'is-step' : undefined}
                    size="sm"
                    disabled={steps.pending}
                    aria-label={`${main.text}: ${where(row)}`}
                    title={main.of && `Mount ${main.of.displayId}${row.spool ? ' instead' : ''}`}
                    onClick={main.run}
                  >
                    {main.text}
                  </Button>
                  <OverflowMenu size="sm" flipped aria-label={more} iconDescription={more}>
                    {list.map((action) => (
                      <OverflowMenuItem key={action.text} itemText={action.text} onClick={action.run} />
                    ))}
                  </OverflowMenu>
                </span>
              );
            },
          },
        ]}
      />
      {steps.dialog}
    </div>
  );
}
