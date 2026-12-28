import { InlineNotification, Modal, Stack } from '@carbon/react';
import { useMutation } from '@tanstack/react-query';
import { markUnregisteredFilamentSpoolAsCustomer } from '../../../api/generated/filament-spools/filament-spools';
import type { UnregisteredFilamentSpool } from '../../../api/generated/models';
import { formatGrams } from '../components/inventoryShared';
import { useNotify } from '../shared/toasts';
import { spoolErrorMessage, useRefreshInventory } from '../spoolData';

/** Says that a spool nobody registered belongs to a customer, so its prints charge no material. */
export function CustomerSpoolModal({ spool, onClose }: { spool: UnregisteredFilamentSpool; onClose: () => void }) {
  const notify = useNotify();
  const refresh = useRefreshInventory();
  const name = spool.subBrand ?? spool.materialType ?? 'This spool';
  const save = useMutation({
    mutationFn: () => markUnregisteredFilamentSpoolAsCustomer(spool.id),
    onSuccess: async () => {
      await refresh();
      notify({ kind: 'success', title: `${name} belongs to a customer`, subtitle: 'Its prints charge no material.' });
      onClose();
    },
  });
  return (
    <Modal
      open
      size="sm"
      modalHeading="Does this spool belong to a customer?"
      primaryButtonText={save.isPending ? 'Saving…' : 'Belongs to a customer'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={save.isPending}
      onRequestClose={() => {
        if (!save.isPending) onClose();
      }}
      onRequestSubmit={() => save.mutate()}
    >
      <Stack gap={5}>
        <p>
          The {formatGrams(spool.usedG)} of {name} used in {spool.runs.map((run) => run.displayId).join(', ')} are
          recorded as customer material. Nothing leaves the stock and the jobs do not charge it. Later prints with this
          spool are treated the same way.
        </p>
        <p>This cannot be undone here; correct the material of each run instead.</p>
        {save.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Not saved"
            subtitle={spoolErrorMessage(save.error)}
          />
        )}
      </Stack>
    </Modal>
  );
}
