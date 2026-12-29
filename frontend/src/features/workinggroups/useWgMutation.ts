import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiErrorCode } from '../../api/http-client';
import { refusedFieldOf } from '../../api/refusedField';
import { workingGroupKeys } from './queries';

/** A mutation of the working-group pages: whatever the outcome (also a stale write), everything is read again. */
export function useWgMutation<Variables>(run: (variables: Variables) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSettled: () => client.invalidateQueries({ queryKey: workingGroupKeys.all }),
  });
}

export const TASK_CHANGED = 'This was changed by someone else.';

const ERROR_TEXT: Record<string, string> = {
  working_group_task_state: TASK_CHANGED,
  working_group_purchase_state: 'This purchase was changed by someone else.',
  stale_write: 'Someone else changed this just now. The latest version is shown; try again.',
  purchase_needs_project: 'This purchase reaches the project limit and needs a project.',
  budget_period_closed: 'The budget period is closed.',
  budget_period_missing: 'There is no open budget period today.',
  project_request_required: 'Choose a project request.',
  project_request_unknown: 'This project request does not exist any more.',
  purchase_not_orderable: 'Only approved purchases of a collective order can be ordered.',
  purchases_mixed_periods: 'Choose purchases of one period only.',
  working_group_has_finances: 'The group has purchases or budget shares and cannot be deleted.',
  project_checklist_open: 'The checklist is not complete yet.',
  project_unsettled: 'Not everything of this project is paid yet.',
  project_has_costs: 'Something was bought for this project already, so it cannot be deleted. Stop it instead.',
  project_not_running: 'This project is not running any more.',
  event_has_project: 'This event has a project request already.',
  advance_open: 'This project has an advance already.',
  advance_unsigned: 'The Vorschussantrag that goes along is not signed yet.',
  awareness_not_mailed: 'The concept is saved, but it could not be mailed to HTU. Attach it again to retry.',
  working_group_form_state: 'This form was changed by someone else.',
  form_unsigned: 'The form is not signed yet.',
  form_files_missing: 'The file of an invoice is missing. Add it with “Correct it”.',
  form_responsible_missing: 'The cost centre manager is missing. Management enters them in “Rules and limits”.',
  form_not_signed: 'There is no new digital signature in this file. A drawn signature or a picture does not count.',
  form_signature_broken: 'The file was changed after it was signed. Upload it as the signature service gave it to you.',
  form_does_not_match: 'This file does not belong to this form, or the form has changed since. Download it again.',
  form_fields_missing: 'Fields the app fills in are missing in this PDF.',
  wiref_delivery_failed: 'The mail to HTU was not accepted. The form is still signed; try again later.',
  wiref_not_configured:
    'The app has no address of HTU to mail to yet. Set it in Settings, Invoicing, or hand the form in on paper.',
  wiref_delivery_in_progress: 'The form is being sent right now.',
  working_group_project_state: 'This project was changed by someone else.',
  project_has_purchases: 'This item has purchases and cannot be removed.',
  project_offers_missing: 'Choose an offer for every item that needs offers.',
  working_group_project_request_exists: 'This project number exists already.',
};

/** What to fix when the server refuses one field of a project, purchase or plan item. */
const FIELD_TEXT: Record<string, string> = {
  title: 'Enter a title of at most 120 characters.',
  goal: '"What is it for?" is too long.',
  startsOn: 'Check the date in "From".',
  endsOn: '"Until" must not be before "From".',
  people: 'Enter between 0 and 100000 people taking part.',
  plannedIncome: 'Enter the planned income as an amount, for example 12,50.',
  item: 'Name every item, with at most 160 characters.',
  text: 'Name the item, with at most 160 characters.',
  link: 'The shop link must be a web address such as https://shop.example/item (plain http is not accepted).',
  quantity: 'Enter an amount of at least 1.',
  unitPrice: 'Enter the price as an amount, for example 12,50.',
  plannedAmount: 'Enter the planned amount as an amount, for example 12,50.',
  amount: 'Enter an amount, for example 12,50.',
  advanceAmount: 'Enter an amount up to the planned costs.',
  iban: 'This IBAN is not valid. Check it for typing mistakes.',
  payeeName: 'Enter the company of the invoice.',
  invoiceDate: 'Check the date on the invoice. It cannot be in the future.',
  date: 'Check the date on the invoice. It cannot be in the future.',
  neededOn: 'Check the day the money is needed.',
  transferOn: 'The day of the transfer must not be in the past.',
  purchaseIds: 'These purchases cannot be on one invoice.',
  budget: 'Choose a budget.',
  budgetGroupId: 'Choose a budget.',
  groupId: 'Choose a working group.',
  awarenessEmail: 'Enter an e-mail address.',
  dueOn: 'Check the due date.',
  name: 'Enter a name.',
};

/** The message for a refused field: this page's wording when it has one, else the field named by the API client. */
export function fieldErrorText(error: unknown): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const field = refusedFieldOf(error.data);
  if (!field) return undefined;
  const last = field.split('.').pop() ?? field;
  const row = /\.(\d+)\./.exec(field);
  const text = FIELD_TEXT[field] ?? FIELD_TEXT[last];
  if (!text) return error.message;
  return row ? `Row ${Number(row[1]) + 1}: ${text}` : text;
}

/** The message for a failed action: known error codes (state conflicts, finance rules) and refused fields have their
 * own wording. */
export function taskErrorText(error: unknown, fallback: string): string {
  const code = apiErrorCode(error);
  if (code && ERROR_TEXT[code]) return ERROR_TEXT[code];
  return fieldErrorText(error) ?? fallback;
}

/** The inline message for a failed save: a stale write has its own wording. */
export function saveErrorText(error: unknown): string | null {
  if (!error) return null;
  if (apiErrorCode(error) === 'stale_write') {
    return 'Someone else changed this just now. The latest version is shown; try again.';
  }
  return taskErrorText(error, 'Not saved. Check your connection and try again.');
}

export const NOT_A_MEMBER = 'Only members of this working group can do this. Ask its lead to add you.';

/** The message for a failed create that only members of the group may do: a refusal (403 or 404) is no input mistake. */
export function createErrorText(error: unknown, fallback: string): string {
  const text = taskErrorText(error, '');
  if (text) return text;
  if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return NOT_A_MEMBER;
  return fallback;
}
