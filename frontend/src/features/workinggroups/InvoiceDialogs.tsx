import { useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  FormGroup,
  InlineNotification,
  RadioButton,
  RadioButtonGroup,
  TextInput,
} from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useFieldArray, useForm, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import type {
  WorkingGroupForm,
  WorkingGroupFormPay,
  WorkingGroupInvoiceOriginal,
  WorkingGroupPurchase,
} from '../../api/generated/models';
import {
  createWorkingGroupInvoiceForm,
  deleteWorkingGroupFormInvoice,
  updateWorkingGroupForm,
  uploadWorkingGroupFormInvoiceFile,
} from '../../api/generated/working-groups/working-groups';
import { DateInput } from '../../app/DateInput';
import { useNotify } from '../../app/toasts';
import { formatMoney } from '../orders/formatting';
import { fromCents, moneyInputText, parseMoneyInput, toCents } from '../orders/money';
import { FilePick, Shell } from './DialogShell';
import { fileHeaders, fileProblem } from './financeModel';
import { financeRulesOptions } from './financeQueries';
import { FORM_NAME, handInBy } from './formModel';
import { projectOptions } from './projectQueries';
import { daysBetween, formatDateOnly, personName, todayOn } from './taskModel';
import { taskErrorText, useWgMutation } from './useWgMutation';
import { Quote } from './Way';

const IBAN_HINT = 'Only you and management see it. The app deletes it when the money has arrived.';

const amountRule = (value: string) => (parseMoneyInput(value) ?? 0) > 0 || 'Enter the amount on the invoice.';
const ibanRule = (value: string) =>
  /^[A-Za-z]{2}\d{2}[A-Za-z0-9 ]{11,38}$/.test(value.trim()) || 'Enter the IBAN, for example AT61 1904 3002 3457 3201.';

interface InvoiceValues {
  original: WorkingGroupInvoiceOriginal | '';
  file: File | null;
  date: string;
  amount: string;
}

/** How it arrived, the file, the date and the amount: the same for a new invoice and for correcting one. */
function InvoiceFields<Values extends FieldValues>({
  control,
  name,
  id,
  hasFile = false,
  onFile,
}: {
  control: Control<Values>;
  /** The path of the invoice in the form values. */
  name: string;
  id: string;
  hasFile?: boolean;
  onFile?: () => void;
}) {
  const path = (field: keyof InvoiceValues) => `${name}${field}` as FieldPath<Values>;
  return (
    <>
      <Controller
        control={control}
        name={path('original')}
        rules={{ validate: (value: string) => value !== '' || 'Choose how you got it.' }}
        render={({ field, fieldState }) => {
          const paper = field.value === 'paper';
          return (
            <>
              <RadioButtonGroup
                legendText="How did you get the invoice?"
                name={`${id}-original`}
                orientation="vertical"
                valueSelected={field.value}
                invalid={Boolean(fieldState.error)}
                invalidText={fieldState.error?.message}
                onChange={(value) => field.onChange(value)}
              >
                <RadioButton id={`${id}-digital`} value="digital" labelText="By mail or as a PDF" />
                <RadioButton id={`${id}-paper`} value="paper" labelText="On paper" />
              </RadioButtonGroup>
              {field.value !== '' && (
                <Controller
                  control={control}
                  name={path('file')}
                  rules={{
                    validate: (value: File | null) =>
                      fileProblem(value) ?? (value || hasFile || paper ? true : 'Upload the invoice.'),
                  }}
                  render={({ field: file, fieldState: fileState }) => (
                    <FilePick
                      label={paper ? 'Photo of the invoice (optional)' : 'Invoice'}
                      hint={
                        paper
                          ? 'The paper is the original. Give it to management, it goes to HTU with the form.'
                          : 'The file is the original. Upload it as you got it, no scan and no screenshot.'
                      }
                      file={file.value}
                      current={hasFile ? 'The file from before' : undefined}
                      invalidText={fileState.error?.message}
                      onPick={(picked) => {
                        file.onChange(picked);
                        onFile?.();
                      }}
                    />
                  )}
                />
              )}
            </>
          );
        }}
      />
      <div className="wg-grid2">
        <Controller
          control={control}
          name={path('date')}
          rules={{ validate: (value: string) => value !== '' || 'Enter the date on the invoice.' }}
          render={({ field, fieldState }) => (
            <DateInput
              id={`${id}-date`}
              labelText="Date on the invoice"
              value={field.value}
              onChange={field.onChange}
              invalid={Boolean(fieldState.error)}
              invalidText={fieldState.error?.message}
            />
          )}
        />
        <Controller
          control={control}
          name={path('amount')}
          rules={{ validate: amountRule }}
          render={({ field, fieldState }) => (
            <TextInput
              id={`${id}-amount`}
              labelText="Amount on the invoice"
              inputMode="decimal"
              invalid={Boolean(fieldState.error)}
              invalidText={fieldState.error?.message}
              {...field}
            />
          )}
        />
      </div>
    </>
  );
}

const uploadFile = (formId: string, invoiceId: string, file: File) =>
  uploadWorkingGroupFormInvoiceFile(formId, invoiceId, file, { headers: fileHeaders(file) });

interface HandInValues extends InvoiceValues {
  paidWith: 'advance' | 'own';
  company: string;
  iban: string;
  join: boolean;
}

/** One invoice for one or more purchases. The app fills in the form for HTU; the money goes to whoever bought it. */
export function HandInInvoiceDialog({
  purchases: initial,
  all,
  finance,
  onClose,
}: {
  /** What was bought with the invoice. */
  purchases: readonly WorkingGroupPurchase[];
  /** Everything the viewer sees, to offer what else is on the invoice and an open form. */
  all: readonly WorkingGroupPurchase[];
  finance: boolean;
  onClose: () => void;
}) {
  const notify = useNotify();
  const first = initial[0];
  const self = first.how === 'self';
  const [picked, setPicked] = useState<readonly string[]>(initial.map((purchase) => purchase.id));
  const project = useQuery({ ...projectOptions(first.projectId ?? ''), enabled: Boolean(first.projectId) });
  const rules = useQuery(financeRulesOptions);
  const advance = project.data?.advance;
  const holdsAdvance = self && advance?.status === 'received' && advance.payee?.personId === first.requester?.personId;
  const more = all.filter(
    (purchase) =>
      !first.orderId &&
      !initial.some((own) => own.id === purchase.id) &&
      purchase.canHandInReceipt &&
      purchase.how === first.how &&
      purchase.requester?.personId === first.requester?.personId &&
      (purchase.projectId ?? null) === (first.projectId ?? null) &&
      (purchase.groupId ?? null) === (first.groupId ?? null),
  );
  const others = [...initial.slice(1), ...more];
  const chosen = [first, ...others].filter((purchase) => picked.includes(purchase.id));
  const estimate = chosen.reduce((sum, purchase) => sum + toCents(purchase.estimatedTotal), 0);
  const openForm = self
    ? all
        .map((purchase) => purchase.form)
        .find(
          (form) =>
            form?.kind === 'incoming_invoice' &&
            form.status === 'sign' &&
            form.pay === 'refund' &&
            form.canEdit &&
            !form.hasSignedFile &&
            !form.onPaper &&
            form.invoices.length < 8 &&
            form.payee?.personId === first.requester?.personId &&
            (form.projectId ?? null) === (first.projectId ?? null),
        )
    : undefined;

  const { control, handleSubmit, watch, getValues, setValue, register, formState } = useForm<HandInValues>({
    defaultValues: {
      original: '',
      file: null,
      date: '',
      amount: '',
      paidWith: 'advance',
      company: '',
      iban: '',
      join: true,
    },
  });
  const [date, amount, paidWith, join] = watch(['date', 'amount', 'paidWith', 'join']);
  const withAdvance = holdsAdvance && paidWith === 'advance';
  const joins = Boolean(openForm) && join && !withAdvance;
  const needsIban = !withAdvance && !joins;
  const noProject = !first.projectId && !first.orderId;
  const overLimit = noProject && rules.data && (parseMoneyInput(amount) ?? 0) >= toCents(rules.data.projectThreshold);

  const save = useWgMutation(async (values: HandInValues) => {
    const pay: WorkingGroupFormPay = withAdvance ? 'advance' : self ? 'refund' : 'supplier';
    const form = await createWorkingGroupInvoiceForm({
      purchaseIds: chosen.map((purchase) => purchase.id),
      invoiceDate: values.date,
      amount: fromCents(parseMoneyInput(values.amount) ?? 0),
      original: values.original as WorkingGroupInvoiceOriginal,
      pay,
      ...(pay === 'supplier' ? { payeeName: values.company.trim() } : {}),
      ...(needsIban ? { iban: values.iban.trim() } : {}),
      ...(joins && openForm ? { joinFormId: openForm.id } : {}),
    });
    const known = joins ? new Set(openForm?.invoices.map((invoice) => invoice.id)) : new Set<string>();
    const invoice = form.invoices.find((entry) => !known.has(entry.id));
    if (!values.file || !invoice) return;
    try {
      await uploadFile(form.id, invoice.id, values.file);
    } catch {
      notify({
        kind: 'warning',
        title: 'The file is missing',
        subtitle: 'The form is there, but the file was not uploaded. Add it with “Correct it”.',
      });
    }
  });
  const submit = handleSubmit((values) =>
    save.mutate(values, {
      onSuccess: () => {
        notify({
          kind: 'success',
          title: 'The form for HTU is filled in',
          subtitle: finance ? 'Sign it next.' : 'Management signs it next.',
        });
        onClose();
      },
    }),
  );

  return (
    <Shell
      heading="Hand in the invoice"
      label={chosen.length > 1 ? `${chosen.length} purchases` : first.item}
      size="md"
      primary="Hand in"
      pending={save.isPending}
      error={save.isError ? taskErrorText(save.error, 'It was not saved. Check the fields.') : undefined}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <InvoiceFields
        control={control}
        name=""
        id="wg-invoice"
        onFile={() => {
          if (getValues('amount') === '') setValue('amount', moneyInputText(estimate));
        }}
      />
      {others.length > 0 && (
        <FormGroup legendText="Also on this invoice" className="wg-picks">
          {others.map((purchase) => (
            <div key={purchase.id}>
              <Checkbox
                id={`wg-invoice-with-${purchase.id}`}
                labelText={purchase.item}
                checked={picked.includes(purchase.id)}
                onChange={(_, { checked }) =>
                  setPicked((now) => (checked ? [...now, purchase.id] : now.filter((id) => id !== purchase.id)))
                }
              />
              <span>{formatMoney(purchase.estimatedTotal)}</span>
            </div>
          ))}
        </FormGroup>
      )}
      {holdsAdvance && (
        <Controller
          control={control}
          name="paidWith"
          render={({ field }) => (
            <RadioButtonGroup
              legendText="Paid with"
              name="wg-invoice-paid"
              orientation="vertical"
              valueSelected={field.value}
              onChange={(value) => field.onChange(value)}
            >
              <RadioButton id="wg-invoice-advance" value="advance" labelText="The advance from HTU" />
              <RadioButton id="wg-invoice-own" value="own" labelText="My own money" />
            </RadioButtonGroup>
          )}
        />
      )}
      {openForm && !withAdvance && (
        <Controller
          control={control}
          name="join"
          render={({ field }) => (
            <Checkbox
              id="wg-invoice-join"
              labelText={`Add it to your open form (${formatMoney(openForm.amount)}, not signed yet)`}
              checked={field.value}
              onChange={(_, { checked }) => field.onChange(checked)}
            />
          )}
        />
      )}
      {needsIban && (
        <div className={self ? undefined : 'wg-grid2'}>
          {!self && (
            <TextInput
              id="wg-invoice-company"
              labelText="Company"
              invalid={Boolean(formState.errors.company)}
              invalidText={formState.errors.company?.message}
              {...register('company', {
                validate: (value) => self || value.trim() !== '' || 'Enter the company of the invoice.',
              })}
            />
          )}
          <TextInput
            id="wg-invoice-iban"
            labelText={self ? `IBAN of ${personName(first.requester)}` : 'IBAN on the invoice'}
            helperText={self ? IBAN_HINT : undefined}
            placeholder="AT"
            autoComplete="off"
            invalid={Boolean(formState.errors.iban)}
            invalidText={formState.errors.iban?.message}
            {...register('iban', { validate: ibanRule, shouldUnregister: true })}
          />
        </div>
      )}
      <Deadline date={date} />
      {overLimit && (
        <InlineNotification
          kind="warning"
          lowContrast
          hideCloseButton
          title={`${formatMoney(rules.data?.projectThreshold)} or more without a project.`}
          subtitle="You can hand it in. Management has to clear it with HTU."
        />
      )}
    </Shell>
  );
}

function Deadline({ date }: { date: string }) {
  if (date === '') return null;
  const until = handInBy(date);
  return daysBetween(todayOn(), until) < 0 ? (
    <InlineNotification
      kind="warning"
      lowContrast
      hideCloseButton
      title="Older than HTU allows."
      subtitle="Invoices have to be there within four weeks. Hand it in anyway and tell management."
    />
  ) : (
    <p className="wg-helper">Has to be at HTU by {formatDateOnly(until)}.</p>
  );
}

interface FixValues {
  payeeName: string;
  iban: string;
  amount: string;
  transferOn: string;
  invoices: (InvoiceValues & { invoiceId: string; text: string; hasFile: boolean })[];
}

/** Corrects a form that is not at HTU, or that HTU sent back. Afterwards it needs a new signature. */
export function FixFormDialog({ form, onClose }: { form: WorkingGroupForm; onClose: () => void }) {
  const notify = useNotify();
  const advance = form.kind === 'advance';
  const [gone, setGone] = useState<readonly string[]>([]);
  // Every step moves the version on; a second try after a failure goes on from there.
  const version = useRef(form.version);
  const { control, handleSubmit, register, formState } = useForm<FixValues>({
    defaultValues: {
      payeeName: form.payeeName,
      iban: form.iban ?? '',
      amount: moneyInputText(toCents(form.amount)),
      transferOn: form.transferOn ?? '',
      invoices: form.invoices.map((invoice) => ({
        invoiceId: invoice.id,
        text: invoice.text,
        original: invoice.original,
        file: null,
        hasFile: invoice.hasFile,
        date: invoice.date,
        amount: moneyInputText(toCents(invoice.amount)),
      })),
    },
  });
  const { fields, remove } = useFieldArray({ control, name: 'invoices' });
  const save = useWgMutation(async (values: FixValues) => {
    for (const invoiceId of gone) {
      version.current = (await deleteWorkingGroupFormInvoice(form.id, invoiceId)).version;
      setGone((now) => now.filter((id) => id !== invoiceId));
    }
    for (const invoice of values.invoices) {
      if (invoice.file) version.current = (await uploadFile(form.id, invoice.invoiceId, invoice.file)).version;
    }
    await updateWorkingGroupForm(form.id, {
      expectedVersion: version.current,
      ...(form.pay === 'advance' ? {} : { iban: values.iban.trim() }),
      ...(form.pay === 'supplier' ? { payeeName: values.payeeName.trim() } : {}),
      ...(advance
        ? { advanceAmount: fromCents(parseMoneyInput(values.amount) ?? 0), transferOn: values.transferOn }
        : {
            invoices: values.invoices.map((invoice) => ({
              id: invoice.invoiceId,
              date: invoice.date,
              amount: fromCents(parseMoneyInput(invoice.amount) ?? 0),
              original: invoice.original as WorkingGroupInvoiceOriginal,
            })),
          }),
    });
  });
  const submit = handleSubmit((values) =>
    save.mutate(values, {
      onSuccess: () => {
        notify({ kind: 'success', title: 'The form is filled in again', subtitle: 'It needs a new signature.' });
        onClose();
      },
    }),
  );
  return (
    <Shell
      heading={form.status === 'returned' ? 'Fix the form' : `Correct the ${FORM_NAME[form.kind].de}`}
      label={form.title}
      size="md"
      primary={form.status === 'returned' ? 'Hand in again' : 'Save'}
      pending={save.isPending}
      error={save.isError ? taskErrorText(save.error, 'It was not saved. Check the fields.') : undefined}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      {form.status === 'returned' && form.answerReason && <Quote text={form.answerReason} by="HTU" />}
      {fields.map((field, index) => (
        <section key={field.id} className="wg-invoice" aria-label={field.text}>
          {fields.length > 1 && (
            <div className="wg-invoice__head">
              <strong>{field.text}</strong>
              <Button
                kind="ghost"
                size="sm"
                onClick={() => {
                  setGone((now) => [...now, field.invoiceId]);
                  remove(index);
                }}
              >
                Take it off the form
              </Button>
            </div>
          )}
          <InvoiceFields control={control} name={`invoices.${index}.`} id={`wg-fix-${index}`} hasFile={field.hasFile} />
        </section>
      ))}
      {advance && (
        <div className="wg-grid2">
          <TextInput
            id="wg-fix-amount"
            labelText="Amount"
            inputMode="decimal"
            invalid={Boolean(formState.errors.amount)}
            invalidText={formState.errors.amount?.message}
            {...register('amount', { validate: (value) => (parseMoneyInput(value) ?? 0) > 0 || 'Enter an amount.' })}
          />
          <Controller
            control={control}
            name="transferOn"
            rules={{ required: 'Enter the day.' }}
            render={({ field, fieldState }) => (
              <DateInput
                id="wg-fix-transfer"
                labelText="Transfer on"
                value={field.value}
                onChange={field.onChange}
                invalid={Boolean(fieldState.error)}
                invalidText={fieldState.error?.message}
              />
            )}
          />
        </div>
      )}
      {form.pay === 'supplier' && (
        <TextInput
          id="wg-fix-company"
          labelText="Company"
          invalid={Boolean(formState.errors.payeeName)}
          invalidText={formState.errors.payeeName?.message}
          {...register('payeeName', { validate: (value) => value.trim() !== '' || 'Enter the company.' })}
        />
      )}
      {form.pay !== 'advance' && (
        <TextInput
          id="wg-fix-iban"
          labelText={form.pay === 'supplier' ? 'IBAN on the invoice' : `IBAN of ${form.payeeName}`}
          autoComplete="off"
          invalid={Boolean(formState.errors.iban)}
          invalidText={formState.errors.iban?.message}
          {...register('iban', { validate: ibanRule })}
        />
      )}
    </Shell>
  );
}
