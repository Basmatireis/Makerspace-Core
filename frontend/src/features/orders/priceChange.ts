import type { OrderPriceChange, OrderPriceChangeKind } from '../../api/generated/models';
import { decimalText, decimalValidator, parseDecimalText } from '../../app/decimalInput';
import { formatQuantity } from '../machinelogbook/shared/format';
import { formatCents, toCents } from './money';

export const priceChangeKinds: { value: OrderPriceChangeKind; label: string }[] = [
  { value: 'percent_off', label: '% off' },
  { value: 'amount_off', label: '€ off' },
  { value: 'fixed', label: '€ fixed' },
  { value: 'percent_extra', label: '% extra' },
  { value: 'amount_extra', label: '€ extra' },
];

/** A change as a few words: "10 % off", "€5.00 extra", "Fixed price". A price of zero is "Free". */
export function priceChangeText(change: Pick<OrderPriceChange, 'kind' | 'value'>): string {
  const percent = `${formatQuantity(change.value, 2)} %`;
  const amount = formatCents(toCents(change.value));
  switch (change.kind) {
    case 'percent_off':
      return Number(change.value) === 100 ? 'Free' : `${percent} off`;
    case 'amount_off':
      return `${amount} off`;
    case 'fixed':
      return Number(change.value) === 0 ? 'Free' : 'Fixed price';
    case 'percent_extra':
      return `${percent} extra`;
    case 'amount_extra':
      return `${amount} extra`;
  }
}

/** Only a fixed price may be zero, and nothing can be more than 100 % off. */
export const priceChangeValueError = (kind: OrderPriceChangeKind, value: string): string | null => {
  const result = decimalValidator({
    places: 2,
    positive: kind !== 'fixed',
    max: kind === 'percent_off' ? 100 : undefined,
  })(value);
  return result === true ? null : result;
};

/** The price in cents after a change, rounded and never negative, as the server calculates it when the change is saved. */
export function changedCents(base: number, change: Pick<OrderPriceChange, 'kind' | 'value'> | null): number {
  if (!change) return base;
  const value = Number(change.value);
  const result = {
    percent_off: base * (1 - value / 100),
    amount_off: base - toCents(change.value),
    fixed: toCents(change.value),
    percent_extra: base * (1 + value / 100),
    amount_extra: base + toCents(change.value),
  }[change.kind];
  // The tiny addition keeps halves such as 10.005 from falling below the half in binary numbers.
  return Math.max(0, Math.round(result + 1e-7));
}

/** A change while it is typed: how much, how, and why. An empty amount means no change. */
export type PriceDraft = { kind: OrderPriceChangeKind; value: string; reason: string };
export const priceDraft = (change: OrderPriceChange | null): PriceDraft =>
  change
    ? { kind: change.kind, value: decimalText(change.value), reason: change.reason }
    : { kind: 'percent_off', value: '', reason: '' };
export const samePriceDraft = (a: PriceDraft, b: PriceDraft) =>
  a.value.trim() === b.value.trim() &&
  (a.value.trim() === '' || (a.kind === b.kind && a.reason.trim() === b.reason.trim()));
/** The change that was typed, or null while there is no valid amount. */
export const typedChange = (draft: PriceDraft): OrderPriceChange | null =>
  draft.value.trim() && !priceChangeValueError(draft.kind, draft.value)
    ? { kind: draft.kind, value: parseDecimalText(draft.value, { places: 2 })!, reason: draft.reason.trim() }
    : null;
/** Whether the change can be saved: nothing, or a valid amount with a reason. */
export const priceDraftComplete = (draft: PriceDraft) =>
  draft.value.trim() === '' || (typedChange(draft) !== null && draft.reason.trim() !== '');
