import { apiErrorCode } from '../../../api/http-client';

const messages: Record<string, string> = {
  kiosk_spool_required: 'Filament from stock needs the spool it came from.',
  insufficient_stock: 'There is not enough of this material in stock. Check the amount or the spool.',
  spool_material_mismatch: 'The spool does not hold this material.',
  material_process_mismatch: 'This material cannot be used on this machine.',
  material_inactive: 'This material is no longer in use.',
  machine_retired: 'This machine no longer takes jobs.',
  stale_write: 'Someone else changed this job meanwhile. Open it again and repeat the change.',
  last_run: 'The only run of a job stays. Change it instead.',
  run_already_assigned: 'Someone has claimed this run already.',
  kiosk_run_recorded: 'Runs recorded by the machine are changed in the app.',
  not_found: 'This job is no longer available on this tablet.',
  slot_occupied: 'The slot holds something already. Unmount it first.',
  slot_unavailable: 'This slot is not in use.',
  spool_already_mounted: 'This spool is mounted in another slot.',
  spool_unavailable: 'Only spools that still hold filament can be mounted.',
  report_changed: 'The printer reports something else now. Look at the slot again.',
  tag_not_detected: 'The printer no longer reports a new tag in this slot. Save without a tag or check the spool.',
  identifier_in_use: 'Another spool carries this tag already.',
  material_not_filament: 'Spools hold filament articles only.',
};

/** A sentence for a failed kiosk staff request. */
export function kioskErrorText(error: unknown) {
  const code = apiErrorCode(error);
  return (code && messages[code]) ?? 'That did not work. Try again, or use the app.';
}

/** A sentence for a failed request of Machines & spools, where a missing resource is a slot or spool. */
export function kioskSpoolErrorText(error: unknown) {
  return apiErrorCode(error) === 'not_found'
    ? 'This slot or spool is no longer available. Go back and look again.'
    : kioskErrorText(error);
}
