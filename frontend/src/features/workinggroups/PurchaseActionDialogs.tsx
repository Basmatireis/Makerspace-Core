import type { WorkingGroupPurchase } from '../../api/generated/models';
import {
  declineWorkingGroupPurchase,
  deleteWorkingGroupPurchase,
  returnWorkingGroupPurchase,
} from '../../api/generated/working-groups/working-groups';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { formatMoney } from '../orders/formatting';
import { ReasonDialog } from './DialogShell';
import { RedactPurchaseDialog } from './FinanceExtraDialogs';
import { HandInInvoiceDialog } from './InvoiceDialogs';
import { EditPurchaseDialog } from './PurchaseDialogs';
import { type Viewer } from './purchaseModel';
import { taskErrorText, useWgMutation } from './useWgMutation';

export type PurchaseDialog = 'edit' | 'again' | 'invoice' | 'return' | 'decline' | 'delete' | 'redact';

/** The dialogs behind `usePurchaseActions`. */
export function PurchaseActionDialogs({
  purchase,
  dialog,
  all,
  viewer,
  onClose,
  onGone,
}: {
  purchase: WorkingGroupPurchase;
  dialog: PurchaseDialog;
  all: readonly WorkingGroupPurchase[];
  viewer: Viewer;
  onClose: () => void;
  onGone?: () => void;
}) {
  const remove = useWgMutation(() => deleteWorkingGroupPurchase(purchase.id));
  switch (dialog) {
    case 'edit':
    case 'again':
      return <EditPurchaseDialog purchase={purchase} again={dialog === 'again'} onClose={onClose} />;
    case 'invoice':
      return (
        <HandInInvoiceDialog
          // What was ordered together has one invoice.
          purchases={
            purchase.orderId
              ? all.filter(
                  (other) =>
                    other.orderId === purchase.orderId &&
                    (other.projectId ?? null) === (purchase.projectId ?? null) &&
                    other.canHandInReceipt,
                )
              : [purchase]
          }
          all={all}
          finance={viewer.finance}
          onClose={onClose}
        />
      );
    case 'return':
      return (
        <ReasonDialog
          heading="Ask for a change"
          label={purchase.item}
          fieldLabel="What should be different?"
          primary="Send back"
          save={(reason) => returnWorkingGroupPurchase(purchase.id, { expectedVersion: purchase.version, reason })}
          onClose={onClose}
        />
      );
    case 'decline':
      return (
        <ReasonDialog
          heading="Decline"
          label={purchase.item}
          fieldLabel="Reason"
          primary="Decline"
          hint="The group sees the reason. It can change the request and ask again."
          save={(reason) => declineWorkingGroupPurchase(purchase.id, { expectedVersion: purchase.version, reason })}
          onClose={onClose}
        />
      );
    case 'redact':
      return <RedactPurchaseDialog purchase={purchase} onClose={onClose} />;
    case 'delete':
      return (
        <DestructiveActionDialog
          open
          title="Delete purchase"
          fate="permanent"
          confirmLabel="Delete purchase"
          pending={remove.isPending}
          error={remove.isError ? taskErrorText(remove.error, 'It could not be deleted.') : undefined}
          onClose={onClose}
          onConfirm={() =>
            remove.mutate(undefined, {
              onSuccess: () => {
                onClose();
                onGone?.();
              },
            })
          }
        >
          <p>{purchase.item}</p>
          {purchase.status === 'approved' && <p>{formatMoney(purchase.estimatedTotal)} is free again in the budget.</p>}
        </DestructiveActionDialog>
      );
  }
}
