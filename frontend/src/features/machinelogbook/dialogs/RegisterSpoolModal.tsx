import type { DetectedSpoolTag, FilamentSpool, UnregisteredFilamentSpool } from '../../../api/generated/models';
import { detectedSlotText } from '../detectedSpools';
import { FormDialog } from '../spools/FormDialog';
import { PrintsSoFar, RegisterForm } from '../spools/RegisterForm';

/** Registering a spool on top of another page: from an article, or for a print whose spool nobody registered. */
export function RegisterSpoolModal({
  detected,
  used,
  initialMaterialId,
  onRegistered,
  onClose,
}: {
  /** The tag as a printer reads it now. */
  detected?: DetectedSpoolTag;
  /** The spool as prints used it. */
  used?: UnregisteredFilamentSpool;
  initialMaterialId?: string;
  onRegistered?: (spool: FilamentSpool) => void;
  onClose: () => void;
}) {
  return (
    <FormDialog
      heading="Register spool"
      label={detected ? detectedSlotText(detected) : (used?.machineName ?? undefined)}
      onClose={onClose}
    >
      {used && <PrintsSoFar used={used} />}
      <RegisterForm
        reported={detected ?? used}
        used={used}
        materialId={initialMaterialId}
        onDone={(spool) => {
          onRegistered?.(spool);
          onClose();
        }}
        onClose={onClose}
      />
    </FormDialog>
  );
}
