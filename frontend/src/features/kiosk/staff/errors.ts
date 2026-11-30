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
};

/** A sentence for a failed kiosk staff request. */
export function kioskErrorText(error: unknown) {
  const code = apiErrorCode(error);
  return (code && messages[code]) ?? 'That did not work. Try again, or use the app.';
}
