import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, InlineNotification, Select, SelectItem, TextInput } from '@carbon/react';
import { useMutation } from '@tanstack/react-query';
import {
  consumeFilamentSpool,
  correctFilamentSpoolStock,
} from '../../../api/generated/filament-spools/filament-spools';
import {
  correctMaterialStock,
  receiveInventoryStock,
  recordMaterialConsumption,
} from '../../../api/generated/inventory/inventory';
import type { FilamentSpool, Material } from '../../../api/generated/models';
import { decimalNumber, decimalText, decimalValidator } from '../../../app/decimalInput';
import { formatQuantity, isFilament, toDecimal, toMoney } from '../components/inventoryShared';
import { remainingOf, whereText } from '../components/spoolShared';
import { useNotify } from '../shared/toasts';
import { useCan } from '../shared/useCan';
import { spoolErrorMessage, useRefreshInventory } from '../spoolData';
import { articleUnitLabel } from '../units';

export type BookingKind = 'receive' | 'take' | 'count';
type Values = {
  amount: string;
  packageSize: string;
  paid: string;
  spoolId: string;
  reason: 'used' | 'disposed';
  note: string;
  cost: string;
};
const LOOSE = '';

const copy: Record<BookingKind, { title: string; submit: string }> = {
  receive: { title: 'Receive stock', submit: 'Receive' },
  take: { title: 'Take out', submit: 'Take out' },
  count: { title: 'Count', submit: 'Save count' },
};

/**
 * Receives, takes out or counts stock of one article in place, with the fields that are needed every time. Suppliers,
 * receipts and dates are entered with "Receive stock" above the list.
 */
export function StockBooking({
  article,
  spools,
  kind,
  onClose,
}: {
  article: Material;
  /** Active spools of the article. */
  spools: readonly FilamentSpool[];
  kind: BookingKind;
  onClose: () => void;
}) {
  const can = useCan();
  const notify = useNotify();
  const refresh = useRefreshInventory();
  // The article and spools of the moment the form opened: their versions make a change in between show up.
  const [opened] = useState({ article, spools });
  const filament = isFilament(article);
  const onSpools = filament && can('filament_spools.manage');
  const unit = articleUnitLabel(article.unit, article.countLabel);
  const loose = Number(article.unassignedQuantity);
  const text = (quantity: number) => formatQuantity(quantity, article.unit, article.countLabel);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<Values>({
    defaultValues: {
      amount: kind === 'receive' && filament ? '1' : '',
      packageSize: decimalText(article.packageSize ?? (filament ? 1000 : 1)),
      paid: '',
      spoolId: opened.spools[0]?.id ?? LOOSE,
      reason: 'used',
      note: '',
      cost: '',
    },
  });
  const [spoolId, typed, reason] = watch(['spoolId', 'amount', 'reason']);
  const spool = kind === 'receive' ? undefined : opened.spools.find((item) => item.id === spoolId);
  const there = spool ? remainingOf(spool) : kind === 'count' ? Number(article.quantity) : loose;
  const onOthers = spool ? 0 : Number(article.assignedQuantity);
  const amount = decimalNumber(typed);
  // Stock that turns up in a count needs a cost when the article has never been bought.
  const needsCost = kind === 'count' && amount !== null && amount > there && Number(article.averageUnitCost) === 0;

  const checkAmount = (value: string): true | string => {
    if (kind === 'receive')
      return decimalValidator({ positive: true, ...(filament && { integer: true, max: 500 }) })(value);
    const valid = decimalValidator({ positive: kind === 'take' })(value);
    if (valid !== true) return valid;
    const quantity = decimalNumber(value) ?? 0;
    if (kind === 'take')
      return quantity <= there || `Only ${text(there)} there${onOthers > 0 ? ' off the spools' : ''}`;
    if (quantity < onOthers) return `${text(onOthers)} are on spools. Count those spools instead.`;
    return quantity !== there || 'That is what Core has already.';
  };

  const save = useMutation({
    mutationFn: async (values: Values): Promise<unknown> => {
      const occurredAt = new Date().toISOString();
      const quantity = toDecimal(decimalNumber(values.amount) ?? 0);
      const version = { expectedInventoryVersion: opened.article.inventoryVersion };
      const note = values.note.trim() || null;
      if (kind === 'receive')
        return receiveInventoryStock({
          materialId: article.id,
          ...version,
          // Filament arrives on spools of a size; everything else as one amount.
          packageCount: filament ? Number(quantity) : 1,
          packageSize: filament ? toDecimal(decimalNumber(values.packageSize) ?? 0) : quantity,
          totalPrice: toMoney(decimalNumber(values.paid, { places: 2 }) ?? 0),
          occurredAt,
          ...(filament && {
            placement: onSpools
              ? { mode: 'new_spools' as const, storageLocation: article.storageLocation ?? null }
              : { mode: 'storage' as const },
          }),
        });
      if (kind === 'take') {
        const disposal = values.reason === 'disposed';
        const body = {
          quantity,
          disposal,
          reason: disposal ? ('disposed' as const) : null,
          note,
          occurredAt,
          ...version,
        };
        return spool
          ? consumeFilamentSpool(spool.id, { ...body, expectedSpoolVersion: spool.version })
          : recordMaterialConsumption(article.id, body);
      }
      const body = {
        physicalQuantity: quantity,
        reason: 'inventory_count' as const,
        acquisitionUnitCost: needsCost ? toDecimal(decimalNumber(values.cost) ?? 0) : null,
        note,
        occurredAt,
        ...version,
      };
      return spool
        ? correctFilamentSpoolStock(spool.id, { ...body, expectedSpoolVersion: spool.version })
        : correctMaterialStock(article.id, body);
    },
    onSuccess: async () => {
      await refresh();
      notify({ kind: 'success', title: `${copy[kind].title}: saved`, subtitle: article.name });
      onClose();
    },
    onError: () => void refresh(),
  });
  const submit = handleSubmit((values) => save.mutate(values));

  return (
    <form
      className="inv-book"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h3>{copy[kind].title}</h3>
      {kind !== 'receive' && opened.spools.length > 0 && (
        <Select id="booking-spool" labelText="Where" {...register('spoolId')}>
          {opened.spools.map((item) => (
            <SelectItem
              key={item.id}
              value={item.id}
              text={`${item.displayId}, ${text(remainingOf(item))}, ${whereText(item)}`}
            />
          ))}
          <SelectItem value={LOOSE} text={kind === 'count' ? 'The whole article' : `Not on a spool, ${text(loose)}`} />
        </Select>
      )}
      <div className={kind === 'count' ? undefined : 'inv-book__two'}>
        <TextInput
          id="booking-amount"
          labelText={
            kind === 'receive' && filament ? 'Spools' : `${kind === 'count' ? 'Really there' : 'Amount'} (${unit})`
          }
          helperText={kind === 'count' ? `Core has ${text(there)}` : undefined}
          inputMode="decimal"
          autoComplete="off"
          invalid={!!errors.amount}
          invalidText={errors.amount?.message}
          {...register('amount', { validate: checkAmount })}
        />
        {kind === 'receive' && filament && (
          <TextInput
            id="booking-size"
            labelText="Grams on each"
            inputMode="decimal"
            autoComplete="off"
            invalid={!!errors.packageSize}
            invalidText={errors.packageSize?.message}
            {...register('packageSize', { validate: decimalValidator({ positive: true }) })}
          />
        )}
        {kind === 'take' && (
          <Select id="booking-reason" labelText="Reason" {...register('reason')}>
            <SelectItem value="used" text="Used" />
            <SelectItem value="disposed" text="Thrown away" />
          </Select>
        )}
      </div>
      {kind === 'receive' && (
        <TextInput
          id="booking-paid"
          labelText="Paid in total, €"
          helperText="0 if it was free"
          inputMode="decimal"
          autoComplete="off"
          invalid={!!errors.paid}
          invalidText={errors.paid?.message}
          {...register('paid', { validate: decimalValidator({ places: 2 }) })}
        />
      )}
      {needsCost && (
        <TextInput
          id="booking-cost"
          labelText={`Cost per ${unit}, €`}
          helperText="The article has never been bought, so what turned up needs a cost."
          inputMode="decimal"
          autoComplete="off"
          invalid={!!errors.cost}
          invalidText={errors.cost?.message}
          {...register('cost', { validate: decimalValidator() })}
        />
      )}
      {kind === 'take' && reason === 'disposed' && (
        <TextInput
          id="booking-note"
          labelText="What happened"
          autoComplete="off"
          invalid={!!errors.note}
          invalidText={errors.note?.message}
          {...register('note', { validate: (value) => !!value.trim() || 'Say why it was thrown away.' })}
        />
      )}
      {save.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="The stock was not updated"
          subtitle={spoolErrorMessage(save.error)}
        />
      )}
      <div className="inv-book__two">
        <Button kind="secondary" size="md" disabled={save.isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="md" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : copy[kind].submit}
        </Button>
      </div>
    </form>
  );
}
