import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cancelMachineRun } from '../../../api/generated/machine-runs/machine-runs';
import type { MachineRun } from '../../../api/generated/models';
import { DestructiveActionDialog } from '../../../app/DestructiveActionDialog';
import { machineLogbookKeys } from '../queries';
import { useNotify } from '../shared/toasts';
import { saveError } from './jobFormHelpers';

/** Ends a running manual run now and records it as cancelled. Mount it only while it is open. */
export function CancelRunModal({ run, onClose }: { run: MachineRun; onClose: () => void }) {
  const client = useQueryClient();
  const notify = useNotify();
  const jobName = run.job?.displayId ?? 'the job';
  const cancel = useMutation({
    mutationFn: () => cancelMachineRun(run.id, { expectedVersion: run.version }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: machineLogbookKeys.all });
      notify({
        kind: 'success',
        title: 'Run cancelled',
        subtitle: `${run.displayId} ended now and the price of ${jobName} was recalculated.`,
      });
      onClose();
    },
  });
  return (
    <DestructiveActionDialog
      open
      title="Cancel this run?"
      fate="none"
      confirmLabel="Cancel run"
      cancelLabel="Keep running"
      pending={cancel.isPending}
      onClose={onClose}
      error={
        cancel.isError
          ? saveError(cancel.error, 'The run could not be cancelled. Reload the page and try again.').message
          : undefined
      }
      onConfirm={() => cancel.mutate()}
    >
      <p>
        {run.displayId} ends now and is marked cancelled. Runtime and price of {jobName} are recalculated for the
        shortened run.
      </p>
    </DestructiveActionDialog>
  );
}
