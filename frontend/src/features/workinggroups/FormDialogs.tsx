import type { WorkingGroupForm } from '../../api/generated/models';
import {
  declineWorkingGroupForm,
  deleteWorkingGroupForm,
  downloadWorkingGroupFormInvoiceFile,
  downloadWorkingGroupFormPdf,
  finishWorkingGroupForm,
  getDownloadWorkingGroupFormInvoiceFileUrl,
  getDownloadWorkingGroupFormPdfUrl,
  returnWorkingGroupForm,
} from '../../api/generated/working-groups/working-groups';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { formatMoney } from '../orders/formatting';
import { FilePreview, ReasonDialog, Shell } from './DialogShell';
import { FORM_NAME, answerLabel } from './formModel';
import { FixFormDialog } from './InvoiceDialogs';
import { SignDialog } from './SignDialog';
import { taskErrorText, useWgMutation } from './useWgMutation';
import { WiRefDecisionDialog } from './WiRefDecisionDialog';

export type FormDialog =
  'sign' | 'answer' | 'fix' | 'returned' | 'declined' | 'withdraw' | 'show' | { invoiceId: string };

/** The dialogs behind `useFormActions`. */
export function FormDialogs({
  forms,
  dialog,
  onClose,
}: {
  forms: readonly WorkingGroupForm[];
  dialog: FormDialog;
  onClose: () => void;
}) {
  const form = forms[0];
  if (typeof dialog === 'object') {
    return (
      <FilePreview
        title="Invoice"
        cacheKey={`form-invoice-${dialog.invoiceId}-${form.version}`}
        load={(signal) => downloadWorkingGroupFormInvoiceFile(form.id, dialog.invoiceId, { signal })}
        downloadUrl={getDownloadWorkingGroupFormInvoiceFileUrl(form.id, dialog.invoiceId)}
        onClose={onClose}
      />
    );
  }
  switch (dialog) {
    case 'sign':
      return <SignDialog forms={forms} onClose={onClose} />;
    case 'fix':
      return <FixFormDialog form={form} onClose={onClose} />;
    case 'answer':
      return form.kind === 'project_request' && form.projectId ? (
        <WiRefDecisionDialog projectId={form.projectId} onClose={onClose} />
      ) : (
        <FinishDialog form={form} onClose={onClose} />
      );
    case 'returned':
      return (
        <ReasonDialog
          heading={form.kind === 'project_request' ? 'HTU wants changes' : 'HTU sent it back'}
          label={form.title}
          fieldLabel="What did HTU write?"
          primary="Save"
          hint="Whoever handed it in sees this, corrects it and hands it in again."
          save={(reason) => returnWorkingGroupForm(form.id, { expectedVersion: form.version, reason })}
          onClose={onClose}
        />
      );
    case 'declined':
      return (
        <ReasonDialog
          heading="HTU declined it"
          label={form.title}
          fieldLabel="What did HTU write?"
          primary="Save"
          hint={form.kind === 'project_request' ? 'The group can change the project and ask again.' : undefined}
          save={(reason) => declineWorkingGroupForm(form.id, { expectedVersion: form.version, reason })}
          onClose={onClose}
        />
      );
    case 'withdraw':
      return <WithdrawDialog form={form} onClose={onClose} />;
    case 'show':
      return (
        <FilePreview
          title={FORM_NAME[form.kind].de}
          cacheKey={`form-${form.id}-${form.version}`}
          load={(signal) => downloadWorkingGroupFormPdf(form.id, { signal })}
          downloadUrl={getDownloadWorkingGroupFormPdfUrl(form.id)}
          onClose={onClose}
        />
      );
  }
}

function FinishDialog({ form, onClose }: { form: WorkingGroupForm; onClose: () => void }) {
  const finish = useWgMutation(() => finishWorkingGroupForm(form.id, { expectedVersion: form.version }));
  const paysOut = form.pay !== 'advance';
  return (
    <Shell
      heading={answerLabel(form)}
      label={form.title}
      primary="Save"
      pending={finish.isPending}
      error={finish.isError ? taskErrorText(finish.error, 'It could not be saved. Reload and try again.') : undefined}
      onClose={onClose}
      onSubmit={() => finish.mutate(undefined, { onSuccess: onClose })}
    >
      <p>
        {formatMoney(form.amount)}
        {paysOut && form.payeeName ? ` for ${form.payeeName}` : ''}
      </p>
      {paysOut && (
        <p className="wg-helper">The app deletes the IBAN and the signed form now, nobody needs them any more.</p>
      )}
    </Shell>
  );
}

function WithdrawDialog({ form, onClose }: { form: WorkingGroupForm; onClose: () => void }) {
  const withdraw = useWgMutation(() => deleteWorkingGroupForm(form.id));
  return (
    <DestructiveActionDialog
      open
      title={`Withdraw the ${FORM_NAME[form.kind].de}`}
      fate="permanent"
      confirmLabel="Withdraw"
      pending={withdraw.isPending}
      error={withdraw.isError ? taskErrorText(withdraw.error, 'It could not be withdrawn.') : undefined}
      onClose={onClose}
      onConfirm={() => withdraw.mutate(undefined, { onSuccess: onClose })}
    >
      <p>{form.title}</p>
      {form.kind === 'incoming_invoice' && (
        <p>The form and its invoice files are deleted. The purchases stay and can be handed in again.</p>
      )}
    </DestructiveActionDialog>
  );
}
