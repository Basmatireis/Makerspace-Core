import type { WorkingGroupForm } from '../../api/generated/models';
import { type FormAction } from './formModel';
import { useDialogOpener } from './useDialogOpener';
import { FormDialogs, type FormDialog } from './FormDialogs';

/** Everything that can be done with a form for HTU, with its dialogs. Render `dialogs` once on the page. */
export function useFormActions() {
  const opened = useDialogOpener<{ forms: readonly WorkingGroupForm[]; dialog: FormDialog }>();
  const open = (forms: readonly WorkingGroupForm[], dialog: FormDialog) => {
    if (forms.length > 0) opened.open({ forms, dialog });
  };
  const value = opened.value;
  return {
    open,
    run: (form: WorkingGroupForm, action: FormAction) => open([form], action === 'send' ? 'sign' : action),
    dialogs: value && <FormDialogs forms={value.forms} dialog={value.dialog} onClose={opened.close} />,
  };
}
