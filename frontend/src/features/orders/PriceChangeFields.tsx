import type { ReactNode } from 'react';
import { Button, InlineNotification, Select, SelectItem, TextInput } from '@carbon/react';
import { ArrowRight, Checkmark, Close } from '@carbon/icons-react';
import type { Order, OrderPriceChange, OrderPriceChangeKind } from '../../api/generated/models';
import { DecimalField } from '../../app/DecimalField';
import { RichNotification } from '../../app/RichNotification';
import { formatCents } from './money';
import { OrderErrorText } from './OrderErrorText';
import { priceChangeKinds, priceChangeText, priceChangeValueError, type PriceDraft } from './priceChange';

/** How much a price changes, how, and why. The caller applies or drops it with an `EditBar`. */
export function PriceChangeFields({
  id,
  label,
  draft,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  draft: PriceDraft;
  /** Someone tried to apply it, so a missing reason is shown. */
  checked: boolean;
  onChange: (draft: PriceDraft) => void;
}) {
  const typed = draft.value.trim() !== '';
  const error = typed ? priceChangeValueError(draft.kind, draft.value) : null;
  return (
    <div className="order-edit__price">
      <DecimalField
        size="sm"
        id={`${id}-value`}
        labelText={label}
        placeholder="No change"
        value={draft.value}
        invalid={!!error}
        invalidText={error}
        onChange={(value) => onChange({ ...draft, value })}
      />
      <Select
        size="sm"
        id={`${id}-kind`}
        labelText="How"
        value={draft.kind}
        onChange={(event) => onChange({ ...draft, kind: event.target.value as OrderPriceChangeKind })}
      >
        {priceChangeKinds.map((kind) => (
          <SelectItem key={kind.value} value={kind.value} text={kind.label} />
        ))}
      </Select>
      <TextInput
        size="sm"
        id={`${id}-reason`}
        labelText="Reason"
        placeholder={typed ? 'Why, for example voucher' : ''}
        maxLength={500}
        value={draft.reason}
        invalid={checked && typed && !draft.reason.trim()}
        invalidText="Say why the price changes"
        onChange={(event) => onChange({ ...draft, reason: event.target.value })}
      />
    </div>
  );
}

/** Apply and Cancel below the fields of a change, with the amount it leads to. */
export function EditBar({
  order,
  before,
  after,
  asked,
  pending,
  error,
  onApply,
  onCancel,
  children,
}: {
  order: Order;
  before: number;
  after: number;
  /** Someone tried to go on without applying the change. */
  asked: boolean;
  pending: boolean;
  error: Error | null;
  onApply: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  return (
    <>
      {error && (
        <RichNotification kind="error" title="Not saved">
          <OrderErrorText error={error} order={order} />
        </RichNotification>
      )}
      {asked && (
        <InlineNotification
          className="order-edit__asked"
          kind="warning"
          lowContrast
          hideCloseButton
          title="Not applied yet"
          subtitle="Apply or cancel this change first."
        />
      )}
      <div className="order-edit__bar">
        <Button size="sm" renderIcon={Checkmark} onClick={onApply}>
          {pending ? 'Saving…' : 'Apply'}
        </Button>
        <Button size="sm" kind="secondary" renderIcon={Close} onClick={onCancel}>
          Cancel
        </Button>
        <span className="order-edit__result" aria-live="polite">
          {before !== after && (
            <>
              <span className="sales-secondary">New amount</span> {formatCents(before)}{' '}
              <ArrowRight aria-label="becomes" /> <strong>{formatCents(after)}</strong>
            </>
          )}
        </span>
        {children}
      </div>
    </>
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
