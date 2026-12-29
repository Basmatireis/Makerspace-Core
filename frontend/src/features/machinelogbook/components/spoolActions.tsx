/* eslint-disable react-refresh/only-export-components -- the spool dialogs and the list of actions belong together */
import { useMutation } from '@tanstack/react-query';
import type { FilamentSpool } from '../../../api/generated/models';
import { unmountPrinterSpool } from '../../../api/generated/printing/printing';
import { DestructiveActionDialog } from '../../../app/DestructiveActionDialog';
import { BinActionDialog } from '../dialogs/BinDialogs';
import { EditSpoolModal } from '../dialogs/EditSpoolModal';
import { IdentifierModal } from '../dialogs/IdentifierModal';
import { useNotify } from '../shared/toasts';
import type { useSpoolPermissions } from '../shared/useSpoolPermissions';
import { spoolErrorMessage, useRefreshInventory } from '../spoolData';
import { FormDialog } from '../spools/FormDialog';
import { MoveForm, RebookForm, RetireForm, WeighForm } from '../spools/SpoolForms';
import { isRetired, mountText } from './spoolShared';

export type SpoolDialog =
  'weigh' | 'retire' | 'rebook' | 'edit' | 'identifier' | 'mount' | 'unmount' | 'restore' | 'purge';

/** Which actions a spool offers, in menu order. */
export function spoolActionsFor(spool: FilamentSpool, allowed: ReturnType<typeof useSpoolPermissions>) {
  const retired = isRetired(spool);
  const items: { id: SpoolDialog; label: string; danger?: boolean }[] = [];
  if (retired) {
    if (allowed.move) items.push({ id: 'restore', label: 'Restore' });
    if (allowed.purge) items.push({ id: 'purge', label: 'Delete permanently', danger: true });
    return items;
  }
  if (allowed.move) items.push({ id: 'weigh', label: 'Weigh' });
  if (allowed.mount) items.push({ id: 'mount', label: spool.mounted ? 'Move to another slot' : 'Mount' });
  if (allowed.mount && spool.mounted && spool.mountedOn) items.push({ id: 'unmount', label: 'Unmount' });
  if (allowed.rebook) items.push({ id: 'rebook', label: 'Rebook prints' });
  if (allowed.edit) items.push({ id: 'identifier', label: 'Add identifier' });
  if (allowed.edit) items.push({ id: 'edit', label: 'Edit spool' });
  if (allowed.move) items.push({ id: 'retire', label: 'Retire', danger: true });
  return items;
}

function UnmountDialog({ spool, onClose }: { spool: FilamentSpool; onClose: () => void }) {
  const notify = useNotify();
  const refresh = useRefreshInventory();
  const unmount = useMutation({
    mutationFn: () => unmountPrinterSpool(spool.mountedOn?.slotId ?? ''),
    onSuccess: async () => {
      notify({ kind: 'success', title: `${spool.displayId} unmounted` });
      onClose();
      await refresh();
    },
    onError: () => {
      void refresh();
    },
  });
  return (
    <DestructiveActionDialog
      open
      title={`Unmount ${spool.displayId}?`}
      fate="none"
      confirmLabel="Unmount"
      pending={unmount.isPending}
      error={unmount.isError ? spoolErrorMessage(unmount.error) : undefined}
      onClose={onClose}
      onConfirm={() => unmount.mutate()}
    >
      <p>
        The spool leaves {mountText(spool.mountedOn) ?? 'its slot'} and is in storage again. Runs on that slot no longer
        book on it.
      </p>
    </DestructiveActionDialog>
  );
}

/** The dialog of one spool action. Render it while `dialog` is set. */
export function SpoolDialogs({
  spool,
  dialog,
  onClose,
  onGone,
}: {
  spool: FilamentSpool;
  dialog: SpoolDialog | null;
  onClose: () => void;
  /** The spool left the current list (retired, restored, purged). */
  onGone?: () => void;
}) {
  if (!dialog) return null;
  const label = `${spool.displayId}, ${spool.materialName}`;
  switch (dialog) {
    case 'weigh':
      return (
        <FormDialog heading="Weigh" label={label} onClose={onClose}>
          <WeighForm spool={spool} onClose={onClose} />
        </FormDialog>
      );
    case 'retire':
      return (
        <FormDialog heading="What happened to it?" label={label} onClose={onClose}>
          <RetireForm spool={spool} onClose={onClose} onRetired={onGone} />
        </FormDialog>
      );
    case 'rebook':
      return (
        <FormDialog heading="Rebook prints" label={label} onClose={onClose}>
          <RebookForm spool={spool} onClose={onClose} />
        </FormDialog>
      );
    case 'edit':
      return <EditSpoolModal open onClose={onClose} spool={spool} />;
    case 'identifier':
      return <IdentifierModal open onClose={onClose} spool={spool} />;
    case 'mount':
      return (
        <FormDialog heading="Move" label={label} onClose={onClose}>
          <MoveForm spool={spool} onClose={onClose} />
        </FormDialog>
      );
    case 'unmount':
      return <UnmountDialog spool={spool} onClose={onClose} />;
    case 'restore':
    case 'purge':
      return (
        <BinActionDialog
          mode={dialog}
          entry={{ kind: 'spool', item: spool }}
          onClose={onClose}
          onDone={dialog === 'purge' ? onGone : undefined}
        />
      );
  }
}
