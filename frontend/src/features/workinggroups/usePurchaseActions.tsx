import { useNavigate } from 'react-router-dom';
import type { WorkingGroupProject, WorkingGroupPurchase } from '../../api/generated/models';
import {
  approveWorkingGroupPurchase,
  arrivedWorkingGroupPurchase,
  convertWorkingGroupPurchaseToProject,
  refundedWorkingGroupPurchase,
} from '../../api/generated/working-groups/working-groups';
import { formActionLabel } from './formModel';
import { PURCHASE_ACTION_LABEL, type PurchaseAction, type Viewer } from './purchaseModel';
import { useDialogOpener } from './useDialogOpener';
import { useFormActions } from './useFormActions';
import { saveErrorText, useWgMutation } from './useWgMutation';
import { PurchaseActionDialogs, type PurchaseDialog } from './PurchaseActionDialogs';

/**
 * Everything that can be done with a purchase, for the button in its row as well as for its panel. `all`: every
 * purchase the page has loaded. Render `dialogs` once on the page.
 */
export function usePurchaseActions({
  all,
  viewer,
  onGone,
}: {
  all: readonly WorkingGroupPurchase[];
  viewer: Viewer;
  /** The purchase was deleted. */
  onGone?: () => void;
}) {
  const navigate = useNavigate();
  const forms = useFormActions();
  const opened = useDialogOpener<{ purchase: WorkingGroupPurchase; dialog: PurchaseDialog }>();
  const act = useWgMutation(
    async ({ purchase, action }: { purchase: WorkingGroupPurchase; action: 'approve' | 'arrived' | 'refunded' }) => {
      const body = { expectedVersion: purchase.version };
      if (action === 'approve') return approveWorkingGroupPurchase(purchase.id, body);
      if (action === 'arrived') return arrivedWorkingGroupPurchase(purchase.id, body);
      return refundedWorkingGroupPurchase(purchase.id, body);
    },
  );
  const toProject = useWgMutation((purchase: WorkingGroupPurchase) =>
    convertWorkingGroupPurchaseToProject(purchase.id, { expectedVersion: purchase.version }),
  );
  const open = (purchase: WorkingGroupPurchase, dialog: PurchaseDialog) => opened.open({ purchase, dialog });

  const run = (purchase: WorkingGroupPurchase, action: PurchaseAction) => {
    switch (action) {
      case 'approve':
      case 'arrived':
      case 'refunded':
        toProject.reset();
        act.mutate({ purchase, action });
        return;
      case 'project':
        act.reset();
        toProject.mutate(purchase, {
          onSuccess: (project) => void navigate(`/working-groups/projects/${(project as WorkingGroupProject).id}`),
        });
        return;
      case 'again':
        open(purchase, 'again');
        return;
      case 'invoice':
        open(purchase, 'invoice');
        return;
      case 'order':
        void navigate(`/working-groups/purchases?group=all&order=${purchase.id}`);
        return;
      default:
        if (purchase.form) forms.run(purchase.form, action);
    }
  };

  const value = opened.value;
  return {
    run,
    open,
    forms,
    label: (purchase: WorkingGroupPurchase, action: PurchaseAction) =>
      action === 'sign' || action === 'send' || action === 'answer' || action === 'fix'
        ? purchase.form
          ? formActionLabel(purchase.form, action)
          : ''
        : PURCHASE_ACTION_LABEL[action],
    busy: act.isPending || toProject.isPending,
    error: saveErrorText(act.error ?? toProject.error),
    dialogs: (
      <>
        {value && (
          <PurchaseActionDialogs
            purchase={value.purchase}
            dialog={value.dialog}
            all={all}
            viewer={viewer}
            onClose={opened.close}
            onGone={onGone}
          />
        )}
        {forms.dialogs}
      </>
    ),
  };
}

export type PurchaseActions = ReturnType<typeof usePurchaseActions>;
