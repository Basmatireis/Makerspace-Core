import type { OrderPriceChange, OrderPriceChangeKind } from '../../api/generated/models';
import { decimalValidator } from '../../app/decimalInput';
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
