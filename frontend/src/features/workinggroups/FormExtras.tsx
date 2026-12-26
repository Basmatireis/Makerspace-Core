import type { ReactNode } from 'react';
import { Button } from '@carbon/react';
import type { WorkingGroupForm } from '../../api/generated/models';
import type { useFormActions } from './useFormActions';

/** What can happen to a form besides its next step. */
export function FormExtras({ form, actions }: { form: WorkingGroupForm; actions: ReturnType<typeof useFormActions> }) {
  const extra = (dialog: Parameters<typeof actions.open>[1], text: string, danger = false) => (
    <Button kind={danger ? 'danger--ghost' : 'ghost'} size="md" onClick={() => actions.open([form], dialog)}>
      {text}
    </Button>
  );
  const recipientOnPaper = form.waitingFor === 'recipient' && form.canSend && !form.canSign;
  return (
    <>
      {form.canAnswer && extra('returned', form.kind === 'project_request' ? 'HTU wants changes' : 'HTU sent it back')}
      {form.canAnswer && extra('declined', 'HTU declined it', true)}
      {recipientOnPaper && extra('sign', 'It is signed on paper')}
      {form.status === 'sign' && form.canEdit && extra('fix', 'Correct it')}
      {form.canWithdraw && extra('withdraw', 'Withdraw', true)}
    </>
  );
}

/** A link that acts on this page. */
export function TextButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="cds--link wg-textbtn" onClick={onClick}>
      {children}
    </button>
  );
}
