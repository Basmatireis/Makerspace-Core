import type { FilamentSpool } from '../../../api/generated/models';
import { readingText, type Reading } from '../../machines/filamentModel';
import { LOW_PERCENT, spoolPercent } from '../components/spoolShared';

/** Why a spool needs a look, or nothing. */
export function spoolProblem(spool: FilamentSpool, reading?: Reading | null): string | null {
  if (reading) return readingText(reading);
  const ranOut = spool.attention.find((item) => item.code === 'ran_out_during_run');
  if (ranOut) return ranOut.message;
  return spoolPercent(spool) < LOW_PERCENT ? 'Almost empty' : null;
}
