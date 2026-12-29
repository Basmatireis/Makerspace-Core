import { useState } from 'react';
import { Controller, FormProvider, useForm, useWatch } from 'react-hook-form';
import { Button, Select, SelectItem, SkeletonText, TextArea, TextInput } from '@carbon/react';
import { Checkmark } from '@carbon/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { markUnregisteredFilamentSpoolAsCustomer } from '../../../api/generated/filament-spools/filament-spools';
import type { FilamentSpool, Material, MaterialType, UnregisteredFilamentSpool } from '../../../api/generated/models';
import { FuzzySelectField } from '../../../app/components/FuzzyComboBox';
import { DateInput } from '../../../app/DateInput';
import { dateInAppTimeZone, formatDate, zonedDateTimeToISO } from '../../../app/dateTime';
import { DecimalField } from '../../../app/DecimalField';
import { decimalNumber, decimalText, decimalValidator } from '../../../app/decimalInput';
import type { ArticleValues } from '../components/ArticleFields';
import { DetectedTagPicker } from '../components/DetectedTagPicker';
import { formatGrams, toDecimal, toMoney } from '../components/inventoryShared';
import { trayIdentifier, type TrayIdentifier } from '../components/spoolShared';
import { useNewFilamentArticle } from '../components/useNewFilamentArticle';
import { detectedGrams, suggestArticle, type ReportedFilament } from '../detectedSpools';
import { materialTypesQuery } from '../inventoryQueries';
import { useNotify } from '../shared/toasts';
import { useCan } from '../shared/useCan';
import { errorCode, filamentMaterialsQuery, spoolErrorMessage, useRefreshInventory } from '../spoolData';
import { Compare } from './Compare';
import { FormButtons } from './FormDialog';
import { articleFrom } from './newFilament';
import { NewFilamentFields } from './NewFilamentFields';
import { registerSpool, type Into } from './registerSpool';

type Values = {
  materialId: string;
  /** Register onto an article that is created on save. */
  isNew: boolean;
  article: ArticleValues;
  origin: 'existing_stock' | 'new_acquisition';
  weight: string;
  price: string;
  supplier: string;
  acquiredOn: string;
  reference: string;
  tare: string;
  location: string;
  notes: string;
  tag: string;
  tagKind: TrayIdentifier['kind'];
};

export type RegisterProps = {
  /** What a printer reads from the spool, now or when it printed. */
  reported?: ReportedFilament & { remainPercent?: number | null };
  /** The spool printed already: its prints are booked on it, on top of what is on it now. */
  used?: UnregisteredFilamentSpool;
  /** The article to begin with. */
  materialId?: string;
  into?: Into;
  onDone: (spool: FilamentSpool) => void;
  onClose: () => void;
};

/** What is left of a package after its earlier prints; 1 kg when the article has no package size. */
const leftOfPackage = (packageSize: string | null | undefined, usedGrams: number) =>
  Math.max(0, Math.floor((packageSize != null ? Number(packageSize) : 1000) - usedGrams));

/** The prints a spool was used for before anybody registered it. */
export function PrintsSoFar({ used }: { used: UnregisteredFilamentSpool }) {
  return (
    <section className="inv-stock">
      <p>
        <b>{formatGrams(used.usedG)}</b>
        <span>
          used in {used.runs.length} {used.runs.length === 1 ? 'print' : 'prints'}
        </span>
      </p>
      <p className="inv-quiet">Not booked and not charged until you register the spool.</p>
      <ul className="inv-log">
        {used.runs.map((run) => (
          <li key={run.id}>
            <span>{run.endedAt ? formatDate(run.endedAt) : ''}</span>
            <span>{run.jobDisplayId ?? run.displayId}</span>
            <b>{formatGrams(run.quantityG)}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Says that a spool belongs to a customer, so its prints charge no material. */
function CustomerForm({
  used,
  onBack,
  onDone,
}: {
  used: UnregisteredFilamentSpool;
  onBack: () => void;
  onDone: () => void;
}) {
  const notify = useNotify();
  const refresh = useRefreshInventory();
  const name = used.subBrand ?? used.materialType ?? 'This spool';
  const save = useMutation({
    mutationFn: () => markUnregisteredFilamentSpoolAsCustomer(used.id),
    onSuccess: async () => {
      notify({ kind: 'success', title: `${name} belongs to a customer`, subtitle: 'Its prints charge no material.' });
      onDone();
      await refresh();
    },
  });
  return (
    <div className="inv-book">
      <h3>Does this spool belong to a customer?</h3>
      <p>
        The {formatGrams(used.usedG)} are recorded as the customer&apos;s own material. Nothing leaves the stock and the
        jobs do not charge it. Later prints with this spool are treated the same way. This cannot be undone here.
      </p>
      {save.isError && <p className="inv-problem">Not saved. {spoolErrorMessage(save.error)}</p>}
      <FormButtons>
        <Button kind="secondary" size="md" onClick={onBack}>
          Back
        </Button>
        <Button size="md" disabled={save.isPending} onClick={() => save.mutate()}>
          Not ours
        </Button>
      </FormButtons>
    </div>
  );
}

function RegisterFields({
  reported,
  used,
  materialId,
  into,
  onDone,
  onClose,
  materials,
  types,
}: RegisterProps & { materials: Material[]; types: readonly MaterialType[] }) {
  const can = useCan();
  const notify = useNotify();
  const refresh = useRefreshInventory();
  const newArticle = useNewFilamentArticle();
  const mayCreate = can('inventory.articles.manage');
  const usedGrams = Number(used?.usedG ?? 0);
  const [suggestion] = useState(() => (reported ? suggestArticle(reported, materials, types) : null));
  const suggested = suggestion?.article ?? undefined;
  const today = dateInAppTimeZone(new Date());
  const identifier = trayIdentifier(reported);
  const [searching, setSearching] = useState(!reported || (!suggested && !mayCreate));
  const [more, setMore] = useState(false);
  const [foreign, setForeign] = useState(false);
  const weightFor = (article: Material | undefined) =>
    decimalText(
      (reported &&
        detectedGrams({ remainPercent: reported.remainPercent ?? null }, Number(article?.packageSize ?? 0))) ??
        leftOfPackage(article?.packageSize, usedGrams),
    );
  const originFor = (article: Material | undefined): Values['origin'] =>
    article && Number(article.unassignedQuantity) > usedGrams ? 'existing_stock' : 'new_acquisition';

  const first = materials.find((item) => item.id === materialId) ?? suggested;
  const form = useForm<Values>({
    defaultValues: {
      materialId: first?.id ?? '',
      isNew: Boolean(reported && !first && mayCreate),
      article: articleFrom(suggestion),
      origin: originFor(first),
      weight: weightFor(first),
      price: '',
      supplier: '',
      acquiredOn: today,
      reference: '',
      tare: '',
      location: first?.storageLocation ?? '',
      notes: '',
      tag: identifier?.value ?? '',
      tagKind: identifier?.kind ?? 'nfc',
    },
  });
  const { control, register, handleSubmit, setValue, setError, clearErrors, formState } = form;
  const values = useWatch({ control }) as Values;
  const chosen = values.isNew ? undefined : materials.find((item) => item.id === values.materialId);
  // What earlier prints used left the loose stock with the spool, so it is not available for the rest.
  const loose = chosen ? Math.max(0, Number(chosen.unassignedQuantity) - usedGrams) : 0;
  // Prints may have used all of it: then the loose stock covers a spool that is empty now.
  const fromLoose = chosen ? loose > 0 || (usedGrams > 0 && Number(chosen.unassignedQuantity) >= usedGrams) : false;
  const origin = values.isNew || !fromLoose ? 'new_acquisition' : values.origin;

  const pick = (article: Material | undefined) => {
    clearErrors('materialId');
    setValue('isNew', false);
    setValue('materialId', article?.id ?? '');
    if (!article) return;
    setValue('origin', originFor(article));
    setValue('weight', weightFor(article));
    if (!values.location) setValue('location', article.storageLocation ?? '');
  };
  const save = useMutation({
    mutationFn: async (data: Values) => {
      const material = data.isNew ? await newArticle.ensure(data.article) : chosen;
      if (!material) throw new Error('article missing');
      const tare = decimalNumber(data.tare);
      const tag = data.tag.trim();
      return registerSpool(
        {
          materialId: material.id,
          initialNetWeightG: toDecimal(decimalNumber(data.weight) ?? 0),
          stockMode: origin,
          ...(origin === 'new_acquisition' && {
            totalPrice: toMoney(decimalNumber(data.price, { places: 2 }) ?? 0),
            supplier: data.supplier.trim() || null,
          }),
          tareWeightG: tare == null ? null : toDecimal(tare),
          acquiredOn: data.acquiredOn || null,
          acquisitionReference: data.reference.trim() || null,
          storageLocation: data.location.trim() || null,
          notes: data.notes.trim() || null,
          occurredAt:
            data.acquiredOn === today ? new Date().toISOString() : zonedDateTimeToISO(data.acquiredOn, '12:00'),
          expectedInventoryVersion: material.inventoryVersion,
          identifiers: tag ? [{ kind: data.tagKind, value: tag }] : undefined,
        },
        into,
      );
    },
    onSuccess: async ({ spool, mountError }) => {
      notify(
        mountError
          ? {
              kind: 'warning',
              title: `${spool.displayId} registered, not mounted`,
              subtitle: spoolErrorMessage(mountError, 'Mount it on the page of the printer.'),
            }
          : {
              kind: 'success',
              title: `${spool.displayId} registered`,
              subtitle: into ? `${spool.materialName}, mounted in ${into.label}` : spool.materialName,
            },
      );
      onDone(spool);
      await refresh();
    },
    onError: (error) => {
      if (errorCode(error) === 'identifier_in_use')
        setError('tag', { message: 'This tag is already assigned to a spool.' });
      void refresh();
    },
  });
  const submit = handleSubmit(
    (data) => save.mutate(data),
    (errors) => {
      if (errors.acquiredOn ?? errors.tare ?? errors.tag) setMore(true);
    },
  );
  const failure = save.isError && errorCode(save.error) !== 'identifier_in_use' ? save.error : null;

  if (foreign && used) return <CustomerForm used={used} onBack={() => setForeign(false)} onDone={onClose} />;

  const name = reported?.subBrand ?? reported?.materialType ?? 'this filament';
  const isSuggested = Boolean(suggested && chosen?.id === suggested.id);
  const question = values.isNew
    ? suggested
      ? `New article: ${name}`
      : `Is it a new colour of ${name}?`
    : isSuggested
      ? `Is it ${suggested!.name}?`
      : 'Which article is it?';
  const explanation = values.isNew
    ? suggested
      ? 'Material and colour come from the printer. Registering the spool adds the article.'
      : `We have no ${name} in the colour the printer reports. Registering the spool adds it as a new article.`
    : isSuggested
      ? suggestion?.match === 'same'
        ? 'Material and colour are what the printer reports.'
        : `We have no ${name} in exactly the reported colour, this one comes closest.`
      : chosen
        ? 'You chose this article yourself.'
        : 'Search the inventory for the article on this spool.';
  const link = (text: string, onClick: () => void) => (
    <button type="button" className="cds--link" onClick={onClick}>
      {text}
    </button>
  );

  return (
    <FormProvider {...form}>
      <form
        className="inv-book"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {reported && (
          <>
            <h3>{question}</h3>
            <p>{explanation}</p>
            <Compare
              sides={[
                { caption: 'Printer reports', name, hex: suggestion?.colorHex },
                {
                  caption: values.isNew ? 'New article' : 'In the inventory',
                  name: values.isNew
                    ? [name, values.article.colorName].filter(Boolean).join(' ')
                    : (chosen?.name ?? '—'),
                  hex: values.isNew ? values.article.colorHex || null : chosen?.colorHex,
                },
              ]}
            />
          </>
        )}
        {searching && !values.isNew && (
          <Controller
            control={control}
            name="materialId"
            rules={{ validate: (value, all) => all.isNew || Boolean(value) || 'Choose an article.' }}
            render={({ fieldState }) => (
              <FuzzySelectField
                autoAlign
                id="register-article"
                titleText="Article"
                placeholder="Search filament"
                options={materials.map((item) => ({ id: item.id, label: `${item.name} (${item.displayId})` }))}
                value={values.materialId || null}
                invalid={fieldState.invalid}
                invalidText={fieldState.error?.message}
                onChange={(id) => pick(materials.find((item) => item.id === id))}
              />
            )}
          />
        )}
        <div className="inv-ways">
          {suggested &&
            !isSuggested &&
            link(`Back to ${suggested.name}`, () => {
              pick(suggested);
              setSearching(false);
            })}
          {(!searching || values.isNew) &&
            link(values.isNew ? 'We have it already' : 'Another article', () => {
              pick(undefined);
              setSearching(true);
            })}
          {mayCreate &&
            !values.isNew &&
            link('New article', () => {
              setValue('isNew', true);
              setValue('weight', weightFor(undefined));
            })}
        </div>
        {values.isNew &&
          (newArticle.created ? (
            <p className="inv-quiet">{newArticle.created.name} exists now. Save again to register the spool.</p>
          ) : (
            <NewFilamentFields suggestion={suggestion} reportedColorHex={reported?.colorHex} />
          ))}
        {fromLoose && (
          <Select
            id="register-origin"
            labelText="Where it comes from"
            value={origin}
            onChange={(event) => setValue('origin', event.target.value as Values['origin'])}
          >
            <SelectItem value="existing_stock" text={`Stock not on a spool yet, ${formatGrams(loose)}`} />
            <SelectItem value="new_acquisition" text="Newly bought" />
          </Select>
        )}
        <div className="inv-book__two">
          <Controller
            control={control}
            name="weight"
            rules={{
              validate: (value) => {
                const valid = decimalValidator({ positive: usedGrams <= 0, requiredMessage: 'Enter a weight.' })(value);
                if (valid !== true) return valid;
                return origin === 'existing_stock' && (decimalNumber(value) ?? 0) > loose
                  ? `Only ${formatGrams(loose)} there.`
                  : true;
              },
            }}
            render={({ field, fieldState }) => (
              <DecimalField
                id="register-weight"
                labelText="Left on it now in g"
                helperText={
                  reported?.remainPercent != null
                    ? `Printer says ${reported.remainPercent} %`
                    : reported
                      ? 'The printer does not say'
                      : undefined
                }
                value={field.value}
                onChange={field.onChange}
                invalid={fieldState.invalid}
                invalidText={fieldState.error?.message}
              />
            )}
          />
          {origin === 'new_acquisition' && (
            <Controller
              control={control}
              name="price"
              rules={{ validate: decimalValidator({ places: 2, requiredMessage: 'Enter what it cost, 0 if free.' }) }}
              render={({ field, fieldState }) => (
                <DecimalField
                  id="register-price"
                  labelText="Paid in €"
                  helperText="0 if it was free"
                  value={field.value}
                  onChange={field.onChange}
                  invalid={fieldState.invalid}
                  invalidText={fieldState.error?.message}
                />
              )}
            />
          )}
        </div>
        {more ? (
          <>
            {origin === 'new_acquisition' && (
              <TextInput
                id="register-supplier"
                labelText="Supplier"
                autoComplete="off"
                maxLength={200}
                {...register('supplier')}
              />
            )}
            <div className="inv-book__two">
              <Controller
                control={control}
                name="acquiredOn"
                rules={{
                  validate: (value) =>
                    !value ? 'Enter the date.' : value > today ? 'The date cannot be in the future.' : true,
                }}
                render={({ field, fieldState }) => (
                  <DateInput
                    id="register-date"
                    labelText="Bought on"
                    value={field.value}
                    onChange={field.onChange}
                    invalid={fieldState.invalid}
                    invalidText={fieldState.error?.message}
                    required
                  />
                )}
              />
              <TextInput
                id="register-reference"
                labelText="Invoice or order"
                autoComplete="off"
                maxLength={200}
                {...register('reference')}
              />
            </div>
            <div className="inv-book__two">
              <Controller
                control={control}
                name="tare"
                rules={{ validate: decimalValidator({ optional: true }) }}
                render={({ field, fieldState }) => (
                  <DecimalField
                    id="register-tare"
                    labelText="Empty spool in g"
                    value={field.value}
                    onChange={field.onChange}
                    invalid={fieldState.invalid}
                    invalidText={fieldState.error?.message}
                  />
                )}
              />
              <TextInput
                id="register-location"
                labelText="Place in storage"
                autoComplete="off"
                maxLength={200}
                {...register('location')}
              />
            </div>
            <TextInput
              id="register-tag"
              labelText={values.tagKind === 'bambu_tray_uuid' ? 'Bambu spool identifier' : 'RFID tag'}
              helperText={identifier ? 'Read by the printer.' : 'Lets printers recognise the spool.'}
              autoComplete="off"
              maxLength={255}
              readOnly={Boolean(identifier)}
              invalid={Boolean(formState.errors.tag)}
              invalidText={formState.errors.tag?.message}
              {...register('tag')}
            />
            {!reported && (
              <DetectedTagPicker
                id="register-detected-tag"
                onPick={(found) => {
                  setValue('tag', found.value);
                  setValue('tagKind', found.kind);
                }}
              />
            )}
            <TextArea id="register-notes" labelText="Notes" rows={2} maxLength={2000} {...register('notes')} />
          </>
        ) : (
          link('Supplier, tag, place and more', () => setMore(true))
        )}
        {into?.spool && <p className="inv-quiet">{into.spool.displayId} comes out of the printer.</p>}
        {into && !into.spool && <p className="inv-quiet">It is mounted in {into.label}.</p>}
        {usedGrams > 0 && (
          <p className="inv-quiet">
            The {formatGrams(usedGrams)} used so far are booked on it, and their jobs are priced again.
          </p>
        )}
        {failure && <p className="inv-problem">Not registered. {spoolErrorMessage(failure)}</p>}
        <FormButtons>
          {used && can('machine_jobs.edit') ? (
            <Button kind="tertiary" size="md" onClick={() => setForeign(true)}>
              Not ours
            </Button>
          ) : (
            <Button kind="secondary" size="md" onClick={onClose}>
              Cancel
            </Button>
          )}
          <Button type="submit" size="md" renderIcon={Checkmark} disabled={save.isPending}>
            {into?.spool ? 'Unmount & register' : isSuggested ? 'Yes, register' : 'Register'}
          </Button>
        </FormButtons>
      </form>
    </FormProvider>
  );
}

/**
 * Registers a spool of a filament article, from stock that is not on a spool yet or newly bought. For what a printer
 * read it suggests the article, takes over the tag and the reported level, and books the prints made so far.
 */
export function RegisterForm(props: RegisterProps) {
  const materials = useQuery(filamentMaterialsQuery());
  const types = useQuery({ ...materialTypesQuery(), enabled: Boolean(props.reported) });
  // The form starts from the articles there were when it opened; a refetch must not take the input away.
  if (materials.isError) return <p className="inv-problem">The filament articles could not be loaded.</p>;
  if (!materials.data || (props.reported && types.isPending)) return <SkeletonText paragraph lineCount={6} />;
  return (
    <RegisterFields {...props} materials={materials.data.filter((item) => item.active)} types={types.data ?? []} />
  );
}
