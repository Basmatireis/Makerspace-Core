import { useQueries, useQuery } from '@tanstack/react-query';
import type { FilamentSpool, PrinterProfile } from '../../../api/generated/models';
import { isLoaded, readingOf, slotRows, type Reading, type SlotRow } from '../../machines/filamentModel';
import { connectorSilent } from '../../machines/machineModel';
import { liveStatusQuery } from '../connectorQueries';
import { isFdm } from '../processConfig';
import { machineActivityQuery, machinesQuery, printerQuery } from '../queries';
import { useCan } from '../shared/useCan';
import { useNow } from '../shared/useNow';

const REFRESH_MS = 30_000;

export type PrinterSlots = { id: string; name: string; profile: PrinterProfile; rows: SlotRow[] };

/** The slots of all printers with what is mounted in them and what the printers read. Empty without `machines.read`. */
export function usePrinterSlots(spools: readonly FilamentSpool[] | undefined): PrinterSlots[] {
  const allowed = useCan()('machines.read');
  const now = useNow();
  const machines = useQuery({ ...machinesQuery({ pageSize: 100 }), enabled: allowed });
  const activity = useQuery({ ...machineActivityQuery(), enabled: allowed, refetchInterval: REFRESH_MS });
  const printers = (machines.data?.items ?? []).filter(
    (machine) => isFdm(machine.process) && machine.status !== 'retired',
  );
  const connected = (id: string) => {
    const connector = activity.data?.items.find((item) => item.machineId === id)?.connector;
    return (
      Boolean(connector) && connector?.runtimeState !== 'disconnected' && !connectorSilent(connector ?? undefined, now)
    );
  };
  const profiles = useQueries({
    queries: printers.map(({ id }) => ({ ...printerQuery(id), retry: false, refetchInterval: REFRESH_MS })),
  });
  const live = useQueries({
    queries: printers.map(({ id }) => ({
      ...liveStatusQuery(id),
      enabled: connected(id),
      retry: false,
      refetchInterval: REFRESH_MS,
    })),
  });
  return printers.flatMap((machine, index) => {
    const profile = profiles[index]?.data;
    if (!profile) return [];
    const detection = connected(machine.id) ? (live[index]?.data?.status ?? null) : null;
    return [{ id: machine.id, name: machine.name, profile, rows: slotRows(profile, detection, spools ?? []) }];
  });
}

/** The slot a spool is mounted in, and what the printer reads there instead of it. */
export type MountedSlot = { printer: PrinterSlots; row: SlotRow; reading: Reading | null };

export function mountedSlots(
  printers: readonly PrinterSlots[],
  spools: readonly FilamentSpool[],
): Map<string, MountedSlot> {
  return new Map(
    printers.flatMap((printer) =>
      printer.rows.flatMap((row): [string, MountedSlot][] =>
        row.slot.spoolId ? [[row.slot.spoolId, { printer, row, reading: readingOf(row, spools) }]] : [],
      ),
    ),
  );
}

/** "H2D, AMS 1, Slot 2": the unit only where a printer has several. */
export const slotLabel = ({ name, rows }: Pick<PrinterSlots, 'name' | 'rows'>, { unit, slot }: SlotRow) =>
  [name, new Set(rows.map((row) => row.unit.id)).size > 1 && unit.name, slot.name].filter(Boolean).join(', ');

/** How full the printer says a slot is, or nothing when it does not say. */
export const reportedPercent = ({ tray }: SlotRow) => (isLoaded(tray) ? (tray.remainPercent ?? undefined) : undefined);
