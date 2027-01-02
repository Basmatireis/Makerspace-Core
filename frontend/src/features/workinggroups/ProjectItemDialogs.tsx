import { TextArea, TextInput } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import type { WorkingGroupProject, WorkingGroupProjectItem } from '../../api/generated/models';
import {
  createWorkingGroupProjectItem,
  createWorkingGroupProjectOffer,
  requestWorkingGroupProjectAdvance,
  updateWorkingGroupProjectItem,
  uploadWorkingGroupProjectOfferFile,
} from '../../api/generated/working-groups/working-groups';
import { DateInput } from '../../app/DateInput';
import { formatDate, dateInAppTimeZone } from '../../app/dateTime';
import { useNotify } from '../../app/toasts';
import { formatCents, fromCents, moneyInputText, parseMoneyInput, toCents } from '../orders/money';
import { FilePick, Shell } from './DialogShell';
import { fileHeaders, fileProblem, shopLinkProblem } from './financeModel';
import { financeRulesOptions } from './financeQueries';
import { transferDay } from './formModel';
import { formatDateOnly } from './taskModel';
import { createErrorText, taskErrorText, useWgMutation } from './useWgMutation';

const positive = (value: string) => (parseMoneyInput(value) ?? 0) > 0 || 'Enter an amount.';

interface ItemValues {
  text: string;
  quantity: string;
  price: string;
  link: string;
  note: string;
}

/** A line of the cost plan: what, how many and the highest price of one. */
export function ItemDialog({
  project,
  item,
  onClose,
}: {
  project: WorkingGroupProject;
  item?: WorkingGroupProjectItem;
  onClose: () => void;
}) {
  const rules = useQuery(financeRulesOptions);
  const { register, handleSubmit, watch, formState } = useForm<ItemValues>({
    defaultValues: {
      text: item?.text ?? '',
      quantity: String(item?.quantity ?? 1),
      price: item ? moneyInputText(toCents(item.unitPrice)) : '',
      link: item?.link ?? '',
      note: item?.note ?? '',
    },
  });
  const cents = parseMoneyInput(watch('price')) ?? 0;
  const total = cents * (Number(watch('quantity')) || 0);
  const offersFrom = rules.data ? toCents(rules.data.offersThreshold) : undefined;
  const save = useWgMutation((values: ItemValues) => {
    const body = {
      text: values.text.trim(),
      quantity: Number(values.quantity),
      unitPrice: fromCents(parseMoneyInput(values.price) ?? 0),
      link: values.link.trim() || undefined,
      note: values.note.trim() || undefined,
    };
    return item
      ? updateWorkingGroupProjectItem(project.id, item.id, { ...body, expectedVersion: project.version })
      : createWorkingGroupProjectItem(project.id, body);
  });
  const submit = handleSubmit((values) => save.mutate(values, { onSuccess: onClose }));
  return (
    <Shell
      heading={item ? 'Edit item' : 'Add item'}
      label={project.title}
      size="md"
      primary="Save"
      pending={save.isPending}
      error={save.isError ? taskErrorText(save.error, 'Check the fields and try again.') : undefined}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <TextInput
        id="wg-item-text"
        labelText="Item"
        invalid={Boolean(formState.errors.text)}
        invalidText={formState.errors.text?.message}
        {...register('text', { validate: (value) => value.trim() !== '' || 'Enter the item.' })}
      />
      <div>
        <div className="wg-grid2">
          <TextInput
            id="wg-item-quantity"
            labelText="Amount"
            inputMode="numeric"
            invalid={Boolean(formState.errors.quantity)}
            invalidText={formState.errors.quantity?.message}
            {...register('quantity', {
              validate: (value) => (Number.isInteger(Number(value)) && Number(value) > 0) || 'Enter a whole number.',
            })}
          />
          <TextInput
            id="wg-item-price"
            labelText="Highest price each"
            inputMode="decimal"
            invalid={Boolean(formState.errors.price)}
            invalidText={formState.errors.price?.message}
            {...register('price', { validate: positive })}
          />
        </div>
        {total > 0 && (
          <p className="wg-helper wg-under">
            {formatCents(total)} in total.
            {offersFrom !== undefined &&
              cents >= offersFrom &&
              ` From ${formatCents(offersFrom)} for one piece on HTU wants three offers.`}
          </p>
        )}
      </div>
      <TextInput
        id="wg-item-link"
        labelText="Link to the shop (optional)"
        invalid={Boolean(formState.errors.link)}
        invalidText={formState.errors.link?.message}
        {...register('link', { validate: shopLinkProblem })}
      />
      <TextArea id="wg-item-note" labelText="Note (optional)" rows={2} {...register('note')} />
    </Shell>
  );
}

interface OfferValues {
  shop: string;
  price: string;
  file: File | null;
}

export function OfferDialog({
  project,
  item,
  onClose,
}: {
  project: WorkingGroupProject;
  item: WorkingGroupProjectItem;
  onClose: () => void;
}) {
  const notify = useNotify();
  const { control, register, handleSubmit, formState } = useForm<OfferValues>({
    defaultValues: { shop: '', price: '', file: null },
  });
  const save = useWgMutation(async (values: OfferValues) => {
    const saved = await createWorkingGroupProjectOffer(project.id, item.id, {
      expectedVersion: project.version,
      shop: values.shop.trim(),
      price: fromCents(parseMoneyInput(values.price) ?? 0),
    });
    const offer = saved.items
      .find((entry) => entry.id === item.id)
      ?.offers.find((entry) => !item.offers.some((old) => old.id === entry.id));
    if (!offer || !values.file) return;
    try {
      await uploadWorkingGroupProjectOfferFile(project.id, offer.id, values.file, {
        headers: fileHeaders(values.file),
      });
    } catch {
      notify({ kind: 'warning', title: 'The file was not saved', subtitle: 'Remove the offer and add it again.' });
    }
  });
  const submit = handleSubmit((values) => save.mutate(values, { onSuccess: onClose }));
  return (
    <Shell
      heading="Add an offer"
      label={item.text}
      size="md"
      primary="Add"
      pending={save.isPending}
      error={save.isError ? taskErrorText(save.error, 'The offer was not saved.') : undefined}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <div className="wg-grid2">
        <TextInput
          id="wg-offer-shop"
          labelText="Company"
          invalid={Boolean(formState.errors.shop)}
          invalidText={formState.errors.shop?.message}
          {...register('shop', { validate: (value) => value.trim() !== '' || 'Enter the company.' })}
        />
        <TextInput
          id="wg-offer-price"
          labelText="Price each"
          inputMode="decimal"
          invalid={Boolean(formState.errors.price)}
          invalidText={formState.errors.price?.message}
          {...register('price', { validate: positive })}
        />
      </div>
      <Controller
        control={control}
        name="file"
        rules={{ validate: (value) => (value ? (fileProblem(value) ?? true) : 'Choose the offer.') }}
        render={({ field, fieldState }) => (
          <FilePick
            label="Offer"
            hint="A printed page of an online shop is enough. A refusal counts as an offer too."
            file={field.value}
            invalidText={fieldState.error?.message}
            onPick={field.onChange}
          />
        )}
      />
    </Shell>
  );
}

interface AdvanceValues {
  amount: string;
  neededOn: string;
  iban: string;
}

/** A Vorschussantrag for the person who fills it in. */
export function AdvanceDialog({ project, onClose }: { project: WorkingGroupProject; onClose: () => void }) {
  const notify = useNotify();
  const today = dateInAppTimeZone(new Date());
  const early = project.status === 'draft' || project.status === 'returned';
  const max = toCents(project.totals.planned);
  const { control, register, handleSubmit, watch, formState } = useForm<AdvanceValues>({
    defaultValues: {
      amount: '',
      neededOn: project.startsOn && project.startsOn >= today ? project.startsOn : '',
      iban: '',
    },
  });
  const neededOn = watch('neededOn');
  const transfer = neededOn ? transferDay(neededOn) : '';
  const save = useWgMutation((values: AdvanceValues) =>
    requestWorkingGroupProjectAdvance(project.id, {
      expectedVersion: project.version,
      amount: fromCents(parseMoneyInput(values.amount) ?? 0),
      neededOn: values.neededOn,
      iban: values.iban.trim(),
    }),
  );
  const submit = handleSubmit((values) =>
    save.mutate(values, {
      onSuccess: () => {
        notify({
          kind: 'success',
          title: 'The form is filled in',
          subtitle: early ? 'You sign it once management approved the project.' : 'Sign it next.',
        });
        onClose();
      },
    }),
  );
  return (
    <Shell
      heading="Ask for an advance"
      label={project.title}
      size="md"
      primary="Fill in the form"
      pending={save.isPending}
      error={save.isError ? createErrorText(save.error, 'Check the fields and try again.') : undefined}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <div className="wg-grid2">
        <TextInput
          id="wg-adv-amount"
          labelText="Amount"
          helperText={`A part is enough. At most ${formatCents(max)}.`}
          inputMode="decimal"
          invalid={Boolean(formState.errors.amount)}
          invalidText={formState.errors.amount?.message}
          {...register('amount', {
            validate: (value) => {
              const cents = parseMoneyInput(value) ?? 0;
              if (cents <= 0) return 'Enter an amount.';
              return cents <= max || `At most ${formatCents(max)}.`;
            },
          })}
        />
        <Controller
          control={control}
          name="neededOn"
          rules={{
            validate: (value) => {
              if (!value) return 'Choose a day.';
              return value >= today || `Not before ${formatDate(new Date().toISOString())}.`;
            },
          }}
          render={({ field, fieldState }) => (
            <DateInput
              id="wg-adv-needed"
              labelText="Needed on"
              value={field.value}
              onChange={field.onChange}
              invalid={Boolean(fieldState.error)}
              invalidText={fieldState.error?.message}
            />
          )}
        />
      </div>
      {transfer && (
        <p className="wg-helper">
          {transfer >= today
            ? `HTU transfers it on ${formatDateOnly(transfer)}, three working days before.`
            : 'That is short: HTU usually transfers three working days before.'}
        </p>
      )}
      <p className="wg-helper">HTU gives advances sparingly, usually for events. For anything else ask it first.</p>
      <TextInput
        id="wg-adv-iban"
        labelText="Your IBAN"
        helperText="You are responsible for the money. The app deletes the IBAN once the advance has arrived."
        placeholder="AT"
        autoComplete="off"
        invalid={Boolean(formState.errors.iban)}
        invalidText={formState.errors.iban?.message}
        {...register('iban', { validate: (value) => value.trim() !== '' || 'Enter your IBAN.' })}
      />
    </Shell>
  );
}
