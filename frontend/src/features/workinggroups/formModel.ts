import type { WorkingGroupForm, WorkingGroupFormKind } from '../../api/generated/models';
import { addCalendarDays } from '../../app/dateTime';
import { byWhom, laySteps, type WayLabel, type WayStep } from './wayModel';

export const FORM_NAME: Record<WorkingGroupFormKind, { de: string; en: string }> = {
  project_request: { de: 'Projektantrag', en: 'Project request' },
  incoming_invoice: { de: 'Eingangsrechnung', en: 'Invoice form' },
  advance: { de: 'Vorschussantrag', en: 'Advance request' },
};

export const HTU_ADDRESS = 'HTU Graz, Rechbauerstraße 12, 8010 Graz';
export const SIGNATURE_SERVICE = 'https://www.oesterreich.gv.at/de/landingpages/pdf_signatur_services';

/** What the person looking at a form can do next with it. */
export type FormAction = 'sign' | 'send' | 'answer' | 'fix';

export interface NextStep<Action extends string> {
  /** It waits for the person who is looking at it. */
  mine: boolean;
  text: string;
  action?: Action;
}

const lastStep = (form: WorkingGroupForm) =>
  form.kind === 'project_request'
    ? 'HTU approved'
    : form.pay === 'advance'
      ? 'Settled'
      : form.pay === 'supplier'
        ? 'HTU paid'
        : 'Money arrived';

/** The way of a form: filled in, signed (an advance twice), handed in, answered by HTU. */
export function formSteps(form: WorkingGroupForm, first = 'Filled in'): WayStep[] {
  const signer = (index: number) => form.signatures[index]?.signer || undefined;
  const signatures: WayLabel[] =
    form.kind === 'advance'
      ? [
          [`Signed by ${form.payeeName || 'the recipient'}`, signer(0)],
          ['Signed by management', signer(1)],
        ]
      : [['Signed', signer(0)]];
  const labels: WayLabel[] = [
    [first, byWhom(form.createdBy, form.createdAt)],
    ...signatures,
    ['Handed in at HTU', byWhom(form.sentBy, form.sentAt)],
    [lastStep(form), byWhom(null, form.doneAt)],
  ];
  const handIn = labels.length - 2;
  const at = (index: number, state: WayStep['state']) =>
    laySteps(labels, index, state).map((step, place) => (place === index ? { ...step, label: formStage(form) } : step));
  switch (form.status) {
    case 'sign':
      if (!form.waitingFor) return at(handIn, 'now');
      return at(form.waitingFor === 'recipient' ? 1 : signatures.length, 'now');
    case 'returned':
      return at(handIn, 'ask');
    case 'declined':
      return at(handIn + 1, 'bad');
    case 'sent':
      return at(handIn + 1, 'now');
    default:
      return at(handIn + 1, 'done');
  }
}

/** Where a form stands, in a few words. */
export function formStage(form: WorkingGroupForm): string {
  switch (form.status) {
    case 'sign':
      return form.waitingFor ? 'Sign the form' : 'Hand it in at HTU';
    case 'sent':
      return 'At HTU';
    case 'returned':
      return 'Sent back by HTU';
    case 'declined':
      return 'Declined by HTU';
    default:
      return lastStep(form);
  }
}

export function nextForm(form: WorkingGroupForm): NextStep<FormAction> {
  switch (form.status) {
    case 'sign':
      if (form.waitingFor === 'recipient') {
        return form.canSign
          ? { mine: true, text: 'Needs your signature.', action: 'sign' }
          : { mine: false, text: `Needs the signature of ${form.payeeName || 'the recipient'}.` };
      }
      if (!form.waitingFor && form.withRequest) {
        return { mine: false, text: 'Signed. It goes to HTU together with the Projektantrag.' };
      }
      if (!form.waitingFor) {
        return form.canSend
          ? { mine: true, text: 'Signed. It still has to go to HTU.', action: 'send' }
          : { mine: false, text: 'Signed. Management sends it to HTU.' };
      }
      return form.canSign || form.canSend
        ? { mine: true, text: 'Needs your signature.', action: 'sign' }
        : { mine: false, text: 'Management signs it.' };
    case 'sent': {
      const text =
        form.kind === 'project_request'
          ? 'HTU decides. That usually takes a week.'
          : form.pay === 'advance'
            ? 'HTU checks it.'
            : 'HTU checks it and transfers the money.';
      return { mine: false, text, action: form.canAnswer ? 'answer' : undefined };
    }
    case 'returned':
      return {
        mine: form.canEdit,
        text: `HTU sent it back: ${form.answerReason ?? ''}`,
        action: form.canEdit ? 'fix' : undefined,
      };
    case 'declined':
      return { mine: false, text: `HTU declined it: ${form.answerReason ?? ''}` };
    default:
      return { mine: false, text: 'Done.' };
  }
}

export function answerLabel(form: WorkingGroupForm): string {
  if (form.kind === 'project_request') return 'HTU approved it';
  if (form.kind === 'advance') return 'The advance arrived';
  if (form.pay === 'advance') return 'HTU accepted it';
  return form.pay === 'supplier' ? 'HTU paid it' : 'The money arrived';
}

export const formActionLabel = (form: WorkingGroupForm, action: FormAction) =>
  ({ sign: 'Sign', send: 'Send to HTU', answer: answerLabel(form), fix: 'Fix it' })[action];

/** Four weeks after the invoice, but never after 15 July for an invoice of the business year that ended on 30 June. */
export function handInBy(invoiceDate: string): string {
  const year = invoiceDate.slice(0, 4);
  const fourWeeks = addCalendarDays(invoiceDate, 28);
  return invoiceDate <= `${year}-06-30` && fourWeeks > `${year}-07-15` ? `${year}-07-15` : fourWeeks;
}

/** HTU transfers an advance three working days before it is needed. */
export function transferDay(neededOn: string): string {
  let day = neededOn;
  for (let left = 3; left > 0;) {
    day = addCalendarDays(day, -1);
    if (![0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay())) left -= 1;
  }
  return day;
}

/** Statutes of HTU, §26 (6): needed from 100 people, or with alcohol that is sold or not served in gastronomy. */
export function conceptHint(people: number, alcohol: boolean): { advised: boolean; text: string } {
  if (people >= 100) return { advised: true, text: 'Needed, because 100 or more people take part.' };
  if (alcohol) {
    return { advised: true, text: 'Needed if alcohol is sold or not served in a bar or restaurant.' };
  }
  return { advised: false, text: 'Not needed for this event, but you can attach one.' };
}

export const conceptDue = (startsOn: string) => addCalendarDays(startsOn, -14);
