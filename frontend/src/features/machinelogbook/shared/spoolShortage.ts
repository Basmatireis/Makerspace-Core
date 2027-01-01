import { formatQuantity } from './format';

/**
 * A run may use more than its spool has on record: what was printed was printed. This says so before saving, or
 * returns undefined when the spool has enough. `booked` is what the run took from this spool before.
 */
export function spoolShortageText(quantity: string | null, remaining: string, unit: string, booked = '0') {
  const available = Number(remaining) + Number(booked);
  return quantity !== null && Number(quantity) > available
    ? `The spool has only ${formatQuantity(String(available))} ${unit} left. You can still book this; the spool is then at 0 ${unit}.`
    : undefined;
}
