import { useCan } from './useCan';

/** What the person may do with spools. Weighing, retiring and restoring also need `inventory.correct`. */
export function useSpoolPermissions() {
  const can = useCan();
  const spools = can('filament_spools.manage');
  return {
    /** Weigh, retire and restore: spool and stock-correction permissions. */
    move: spools && can('inventory.correct'),
    /** Descriptive fields and identifiers. */
    edit: spools,
    mount: can('printer_slots.assign') && can('machines.read'),
    /** Move prints from one spool to another. */
    rebook: can('machine_jobs.edit') && can('inventory.read'),
    purge: spools && can('inventory.delete'),
  };
}

/** Whether the person may register spools and read what the dialog needs. */
export function useCanConfirmSpools() {
  const can = useCan();
  const { move } = useSpoolPermissions();
  return move && can('inventory.read') && can('machines.read') && can('machine_jobs.read');
}
