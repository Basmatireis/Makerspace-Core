import { useState, type FocusEvent, type KeyboardEvent } from 'react';
import { Select, SelectItem, TextInput } from '@carbon/react';
import type { OrderPriceChange, OrderPriceChangeKind } from '../../api/generated/models';
import { DecimalField } from '../../app/DecimalField';
import { decimalText, parseDecimalText } from '../../app/decimalInput';
import { priceChangeKinds, priceChangeText, priceChangeValueError } from './priceChange';

type Draft = { kind: OrderPriceChangeKind; value: string; reason: string };

/**
 * Changes a price where it stands: how much, how, and why. It is saved when the fields are left or on Enter, once it
 * has a reason; an empty amount takes the change away. Until then `onUnsavedChange` says that something is typed.
 */
export function PriceChangeFields({
  id,
  name,
  change,
  onSave,
  onUnsavedChange,
}: {
  id: string;
  /** What the price belongs to, for the labels of the fields. */
  name: string;
  change: OrderPriceChange | null;
  onSave: (change: OrderPriceChange | null) => Promise<unknown>;
  onUnsavedChange: (id: string, unsaved: boolean) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const saved: Draft = change
    ? { kind: change.kind, value: decimalText(change.value), reason: change.reason }
    : { kind: 'percent_off', value: '', reason: '' };
  const shown = draft ?? saved;
  const empty = shown.value.trim() === '';
  const valueError = empty ? null : priceChangeValueError(shown.kind, shown.value);
  const needsReason = !empty && shown.reason.trim() === '';

  const edit = (part: Partial<Draft>) => {
    const next = { ...shown, ...part };
    const same =
      next.value === saved.value && next.reason === saved.reason && (next.kind === saved.kind || !next.value);
    // The kind alone changes no price, so without an amount it is only remembered here.
    setDraft(same && next.kind === saved.kind ? null : next);
    onUnsavedChange(id, !same);
  };
  const save = async () => {
    if (!draft || valueError || needsReason || (empty && !change)) return;
    try {
      await onSave(
        empty
          ? null
          : {
              kind: draft.kind,
              value: parseDecimalText(draft.value, { places: 2 }) ?? draft.value,
              reason: draft.reason.trim(),
            },
      );
    } catch {
      return; // The page shows the error; what was typed stays.
    }
    // Something typed while it was saving stays and is saved when the fields are left the next time.
    setDraft((current) => (current === draft ? null : current));
    onUnsavedChange(id, false);
  };
  const leave = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) void save();
  };
  const press = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) void save();
    if (event.key === 'Escape' && draft) {
      setDraft(null);
      onUnsavedChange(id, false);
    }
  };

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- one listener for the fields inside, the group itself is never focused
    <div className="sales-change" role="group" aria-label={`Price of ${name}`} onBlur={leave} onKeyDown={press}>
      <div className="sales-change__amount">
        <DecimalField
          id={`${id}-value`}
          size="sm"
          labelText={`Change the price of ${name}`}
          hideLabel
          placeholder="–"
          value={shown.value}
          invalid={!!valueError}
          invalidText={valueError}
          onChange={(value) => edit({ value })}
        />
        <Select
          id={`${id}-kind`}
          size="sm"
          labelText={`How to change ${name}`}
          hideLabel
          value={shown.kind}
          onChange={(event) => edit({ kind: event.target.value as OrderPriceChangeKind })}
        >
          {priceChangeKinds.map((kind) => (
            <SelectItem key={kind.value} value={kind.value} text={kind.label} />
          ))}
        </Select>
      </div>
      {!empty && (
        <TextInput
          id={`${id}-reason`}
          size="sm"
          labelText={`Reason for ${name}`}
          hideLabel
          placeholder="Reason"
          maxLength={500}
          value={shown.reason}
          warn={needsReason}
          warnText="Needed to change the price"
          onChange={(event) => edit({ reason: event.target.value })}
        />
      )}
    </div>
  );
}

/** A change as text: what it does and why. */
export function PriceChangeSummary({ change }: { change: OrderPriceChange | null }) {
  if (!change) return <>–</>;
  return (
    <div className="sales-cell">
      <span>{priceChangeText(change)}</span>
      <span className="sales-secondary">{change.reason}</span>
    </div>
  );
}
