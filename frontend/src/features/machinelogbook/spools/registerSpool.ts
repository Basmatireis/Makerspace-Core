import {
  addFilamentSpoolIdentifier,
  createFilamentSpool,
  deleteFilamentSpoolIdentifier,
} from '../../../api/generated/filament-spools/filament-spools';
import type { CreateFilamentSpoolRequest, FilamentSpool } from '../../../api/generated/models';
import { mountPrinterSpool, unmountPrinterSpool } from '../../../api/generated/printing/printing';
import { identifierKey } from '../components/spoolShared';

/** The slot a new spool goes into, and what is mounted there until then. */
export type Into = { slotId: string; label: string; taken: boolean; spool?: FilamentSpool };

/**
 * Creates a spool and mounts it. The spool that was in the slot only comes out once the new one exists. When the new
 * one has the tag of the old one, the tag moves with it; if creating fails, the old spool gets it back.
 * A mount that fails is reported and does not undo the registration.
 */
export async function registerSpool(
  body: CreateFilamentSpoolRequest,
  into?: Into,
): Promise<{ spool: FilamentSpool; mountError: unknown }> {
  const old = into?.spool;
  const wanted = new Set((body.identifiers ?? []).map((item) => identifierKey(item.kind, item.value)));
  const moved = (old?.identifiers ?? []).filter((item) => wanted.has(identifierKey(item.kind, item.value)));
  for (const item of moved) await deleteFilamentSpoolIdentifier(old!.id, item.id);
  let spool: FilamentSpool;
  try {
    spool = await createFilamentSpool(body);
  } catch (error) {
    for (const item of moved)
      await addFilamentSpoolIdentifier(old!.id, { kind: item.kind, value: item.value }).catch(() => undefined);
    throw error;
  }
  if (!into) return { spool, mountError: null };
  try {
    if (into.taken) await unmountPrinterSpool(into.slotId);
    await mountPrinterSpool(into.slotId, { spoolId: spool.id });
    return { spool, mountError: null };
  } catch (mountError) {
    return { spool, mountError };
  }
}
