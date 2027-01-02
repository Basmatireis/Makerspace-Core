import { useRef } from 'react';
import {
  Button,
  FormGroup,
  IconButton,
  InlineNotification,
  RadioButton,
  RadioButtonGroup,
  Select,
  SelectItem,
  Stack,
  TextInput,
} from '@carbon/react';
import { Add, Attachment, TrashCan } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import type { WorkingGroupPurchase, WorkingGroupPurchaseHow, WorkingGroupSummary } from '../../api/generated/models';
import {
  createWorkingGroupPurchases,
  downloadWorkingGroupProjectOfferFile,
  updateWorkingGroupPurchase,
  uploadWorkingGroupPurchaseAttachment,
} from '../../api/generated/working-groups/working-groups';
import { useNotify } from '../../app/toasts';
import { formatCents, fromCents, moneyInputText, parseMoneyInput, toCents } from '../orders/money';
import { Shell } from './DialogShell';
import { ACCEPTED_FILES, fileHeaders, fileProblem, shopLinkProblem, withFileType } from './financeModel';
import { financeRulesOptions } from './financeQueries';
import { HTU_ADDRESS } from './formModel';
import { createErrorText, taskErrorText, useWgMutation } from './useWgMutation';
import { Quote } from './Way';

interface ItemValues {
  item: string;
  link: string;
  quantity: string;
  price: string;
  file: File | null;
}

interface AddValues {
  groupId: string;
  how: WorkingGroupPurchaseHow;
  items: ItemValues[];
}

const blankItem = (): ItemValues => ({ item: '', link: '', quantity: '1', price: '', file: null });

/** What a purchase made from a project starts with: its project and cost plan item, and optionally the item's text, shop, price and the chosen offer's file. */
export interface PurchasePrefill {
  projectId: string;
  projectItemId?: string;
  item?: string;
  link?: string;
  quantity?: number;
  /** Price each, in cents. */
  priceCents?: number;
  offerId?: string;
  /** What the running project has left, in cents. */
  leftCents?: number;
}

const rowCents = (row: Pick<ItemValues, 'quantity' | 'price'>) => {
  const quantity = Number(row.quantity);
  return Number.isInteger(quantity) && quantity > 0 ? quantity * (parseMoneyInput(row.price) ?? 0) : 0;
};

const HOW_OPTIONS: { id: WorkingGroupPurchaseHow; label: string; hint: string }[] = [
  {
    id: 'self',
    label: 'I pay and get the money back',
    hint: 'Use your own name and address on the invoice. HTU must not appear on it.',
  },
  {
    id: 'direct',
    label: 'HTU pays the invoice',
    hint: `Address on the invoice: ${HTU_ADDRESS}. Your name must not appear on it.`,
  },
  { id: 'central', label: 'Management orders it', hint: 'It is bought with the next collective order.' },
];

function HowField({ value, onChange }: { value: WorkingGroupPurchaseHow; onChange: (value: unknown) => void }) {
  return (
    <div>
      <RadioButtonGroup
        legendText="Who pays?"
        name="wg-buy-how"
        orientation="vertical"
        valueSelected={value}
        onChange={onChange}
      >
        {HOW_OPTIONS.map((option) => (
          <RadioButton key={option.id} id={`wg-buy-${option.id}`} value={option.id} labelText={option.label} />
        ))}
      </RadioButtonGroup>
      <p className="wg-helper wg-under">{HOW_OPTIONS.find((option) => option.id === value)?.hint}</p>
    </div>
  );
}

/** Several wanted items in one go, each with an optional offer or cart file that is attached after they exist. */
export function AddPurchasesDialog({
  groups,
  initialGroupId,
  prefill,
  onClose,
}: {
  groups: readonly WorkingGroupSummary[];
  initialGroupId: string;
  prefill?: PurchasePrefill;
  onClose: () => void;
}) {
  const notify = useNotify();
  const fileInputs = useRef(new Map<number, HTMLInputElement>());
  const { control, handleSubmit, register, watch, formState } = useForm<AddValues>({
    defaultValues: {
      groupId: initialGroupId || groups[0]?.id || '',
      how: 'self',
      items: [
        prefill
          ? {
              ...blankItem(),
              item: prefill.item ?? '',
              link: prefill.link ?? '',
              quantity: String(prefill.quantity ?? 1),
              price: prefill.priceCents === undefined ? '' : moneyInputText(prefill.priceCents),
            }
          : blankItem(),
      ],
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const items = watch('items');
  const total = items.reduce((sum, row) => sum + rowCents(row), 0);
  const rules = useQuery(financeRulesOptions);
  const threshold = rules.data ? toCents(rules.data.projectThreshold) : undefined;
  const over = threshold ? items.filter((row) => rowCents(row) >= threshold) : [];

  const notAttached = useRef<string[]>([]);
  const create = useWgMutation(async (values: AddValues) => {
    const created = await createWorkingGroupPurchases({
      // A project brings its group, or has none.
      groupId: prefill ? undefined : values.groupId,
      how: values.how,
      projectId: prefill?.projectId,
      projectItemId: prefill?.projectItemId,
      items: values.items.map((row) => ({
        item: row.item.trim(),
        link: row.link.trim() || undefined,
        quantity: Number(row.quantity),
        unitPrice: fromCents(parseMoneyInput(row.price) ?? 0),
      })),
    });
    notAttached.current = [];
    for (const [index, row] of values.items.entries()) {
      const purchase = created.items[index];
      if (!purchase) continue;
      try {
        let file = row.file;
        if (!file && prefill?.offerId && index === 0) {
          const blob = await withFileType(
            await downloadWorkingGroupProjectOfferFile(prefill.projectId, prefill.offerId),
          );
          file = new File([blob], 'offer', { type: blob.type });
        }
        if (!file) continue;
        await uploadWorkingGroupPurchaseAttachment(purchase.id, file, { headers: fileHeaders(file) });
      } catch {
        notAttached.current.push(row.item.trim());
      }
    }
  });
  const submit = handleSubmit((values) =>
    create.mutate(values, {
      onSuccess: () => {
        notify(
          notAttached.current.length > 0
            ? { kind: 'warning', title: 'Added without a file', subtitle: notAttached.current.join(', ') }
            : { kind: 'success', title: values.items.length === 1 ? 'Purchase added' : 'Purchases added' },
        );
        onClose();
      },
    }),
  );

  return (
    <Shell
      heading="Add purchases"
      primary={items.length > 1 ? `Add ${items.length} items` : 'Add'}
      pending={create.isPending}
      label={groups.length === 1 ? groups[0].name : undefined}
      error={create.isError ? createErrorText(create.error, 'Check the fields and try again.') : undefined}
      size="md"
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      {groups.length > 1 && (
        <Select id="wg-buy-group" labelText="Working group" {...register('groupId')}>
          {groups.map((group) => (
            <SelectItem key={group.id} value={group.id} text={group.name} />
          ))}
        </Select>
      )}
      <FormGroup legendText="Items">
        <Stack gap={4}>
          {fields.map((field, index) => (
            <div key={field.id} className={index === 0 ? 'wg-buyrow wg-buyrow--first' : 'wg-buyrow'}>
              <TextInput
                id={`wg-buy-item-${field.id}`}
                labelText="Item"
                invalid={Boolean(formState.errors.items?.[index]?.item)}
                invalidText={formState.errors.items?.[index]?.item?.message}
                {...register(`items.${index}.item`, { validate: (value) => value.trim() !== '' || 'Enter the item.' })}
              />
              <TextInput
                id={`wg-buy-link-${field.id}`}
                labelText="Link to the shop"
                invalid={Boolean(formState.errors.items?.[index]?.link)}
                invalidText={formState.errors.items?.[index]?.link?.message}
                {...register(`items.${index}.link`, { validate: shopLinkProblem })}
              />
              <TextInput
                id={`wg-buy-qty-${field.id}`}
                labelText="Amount"
                inputMode="numeric"
                invalid={Boolean(formState.errors.items?.[index]?.quantity)}
                invalidText={formState.errors.items?.[index]?.quantity?.message}
                {...register(`items.${index}.quantity`, {
                  validate: (value) =>
                    (Number.isInteger(Number(value)) && Number(value) > 0) || 'Enter a whole number.',
                })}
              />
              <TextInput
                id={`wg-buy-price-${field.id}`}
                labelText="Price each"
                inputMode="decimal"
                invalid={Boolean(formState.errors.items?.[index]?.price)}
                invalidText={formState.errors.items?.[index]?.price?.message}
                {...register(`items.${index}.price`, {
                  validate: (value) => {
                    const cents = parseMoneyInput(value);
                    return (cents !== null && cents > 0) || 'Enter a price.';
                  },
                })}
              />
              <Controller
                control={control}
                name={`items.${index}.file`}
                rules={{ validate: (value) => fileProblem(value) ?? true }}
                render={({ field: fileField, fieldState }) => (
                  <div className="wg-buyrow__file">
                    <input
                      ref={(element) => {
                        if (element) fileInputs.current.set(index, element);
                        else fileInputs.current.delete(index);
                      }}
                      type="file"
                      className="wg-visually-hidden"
                      tabIndex={-1}
                      accept={ACCEPTED_FILES}
                      aria-label={`File for item ${index + 1}`}
                      onChange={(event) => {
                        fileField.onChange(event.target.files?.[0] ?? null);
                        event.target.value = '';
                      }}
                    />
                    <IconButton
                      kind={fileField.value ? 'secondary' : 'ghost'}
                      size="md"
                      label={fileField.value ? `Remove ${fileField.value.name}` : 'Attach a file'}
                      aria-pressed={Boolean(fileField.value)}
                      onClick={() =>
                        fileField.value ? fileField.onChange(null) : fileInputs.current.get(index)?.click()
                      }
                    >
                      <Attachment />
                    </IconButton>
                    {fieldState.error && <p className="wg-buyrow__error">{fieldState.error.message}</p>}
                  </div>
                )}
              />
              <IconButton
                kind="ghost"
                size="md"
                label="Remove item"
                disabled={fields.length === 1}
                onClick={() => remove(index)}
              >
                <TrashCan />
              </IconButton>
            </div>
          ))}
          <div className="wg-buytotal">
            <Button kind="ghost" size="md" renderIcon={Add} onClick={() => append(blankItem())}>
              Add another item
            </Button>
            <span>
              Estimated total <strong>{formatCents(total)}</strong>
            </span>
          </div>
        </Stack>
      </FormGroup>
      <Controller
        control={control}
        name="how"
        render={({ field }) => <HowField value={field.value} onChange={field.onChange} />}
      />
      {prefill?.leftCents !== undefined && total > 0 && (
        <p className="wg-helper">
          {total <= prefill.leftCents
            ? `Covered by the project, ${formatCents(prefill.leftCents - total)} left after it.`
            : `${formatCents(total - prefill.leftCents)} more than the project has left. Management decides.`}
        </p>
      )}
      {!prefill && over.length > 0 && (
        <InlineNotification
          kind="info"
          lowContrast
          hideCloseButton
          title={over.length === 1 ? `“${over[0].item || 'This item'}” needs a project.` : 'Some items need a project.'}
          subtitle={`HTU wants a project request from ${formatCents(threshold ?? 0)} on. After adding it, one click makes it a project.`}
        />
      )}
    </Shell>
  );
}

interface EditValues {
  item: string;
  link: string;
  quantity: string;
  price: string;
  how: WorkingGroupPurchaseHow;
}

/** Changes a purchase nobody has bought yet. `again`: it was declined or sent back and is asked for once more. */
export function EditPurchaseDialog({
  purchase,
  again,
  onClose,
}: {
  purchase: WorkingGroupPurchase;
  again: boolean;
  onClose: () => void;
}) {
  const { control, handleSubmit, register, watch, formState } = useForm<EditValues>({
    defaultValues: {
      item: purchase.item,
      link: purchase.link ?? '',
      quantity: String(purchase.quantity),
      price: moneyInputText(toCents(purchase.unitPrice)),
      how: purchase.how,
    },
  });
  const total = rowCents(watch());
  const more = purchase.status === 'approved' && total > toCents(purchase.estimatedTotal);
  const save = useWgMutation((values: EditValues) =>
    updateWorkingGroupPurchase(purchase.id, {
      expectedVersion: purchase.version,
      item: values.item.trim(),
      link: values.link.trim() || undefined,
      quantity: Number(values.quantity),
      unitPrice: fromCents(parseMoneyInput(values.price) ?? 0),
      how: values.how,
    }),
  );
  const submit = handleSubmit((values) => save.mutate(values, { onSuccess: onClose }));
  return (
    <Shell
      heading={again ? 'Change and ask again' : 'Edit purchase'}
      label={purchase.projectTitle || purchase.groupName}
      size="md"
      primary={again ? 'Ask again' : 'Save'}
      pending={save.isPending}
      error={save.isError ? taskErrorText(save.error, 'Check the fields and try again.') : undefined}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      {again && purchase.declineReason && <Quote text={purchase.declineReason} />}
      <TextInput
        id="wg-edit-item"
        labelText="Item"
        invalid={Boolean(formState.errors.item)}
        invalidText={formState.errors.item?.message}
        {...register('item', { validate: (value) => value.trim() !== '' || 'Enter the item.' })}
      />
      <TextInput
        id="wg-edit-link"
        labelText="Link to the shop"
        invalid={Boolean(formState.errors.link)}
        invalidText={formState.errors.link?.message}
        {...register('link', { validate: shopLinkProblem })}
      />
      <div className="wg-grid2">
        <TextInput
          id="wg-edit-quantity"
          labelText="Amount"
          inputMode="numeric"
          invalid={Boolean(formState.errors.quantity)}
          invalidText={formState.errors.quantity?.message}
          {...register('quantity', {
            validate: (value) => (Number.isInteger(Number(value)) && Number(value) > 0) || 'Enter a whole number.',
          })}
        />
        <TextInput
          id="wg-edit-price"
          labelText="Price each"
          inputMode="decimal"
          invalid={Boolean(formState.errors.price)}
          invalidText={formState.errors.price?.message}
          {...register('price', { validate: (value) => (parseMoneyInput(value) ?? 0) > 0 || 'Enter a price.' })}
        />
      </div>
      <Controller
        control={control}
        name="how"
        render={({ field }) => <HowField value={field.value} onChange={field.onChange} />}
      />
      {more && !purchase.projectId && (
        <InlineNotification
          kind="info"
          lowContrast
          hideCloseButton
          title="More than approved."
          subtitle="Management has to approve it again."
        />
      )}
    </Shell>
  );
}
