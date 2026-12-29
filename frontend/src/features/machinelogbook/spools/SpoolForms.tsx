import { useState, type FormEvent } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import {
  Button,
  Checkbox,
  RadioButton,
  RadioButtonGroup,
  Select,
  SelectItem,
  SelectItemGroup,
  SkeletonText,
} from '@carbon/react';
import { WarningAltFilled } from '@carbon/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  correctFilamentSpoolStock,
  listFilamentSpoolPrints,
  rebookFilamentSpoolPrints,
  retireFilamentSpool,
  updateFilamentSpool,
} from '../../../api/generated/filament-spools/filament-spools';
import type { FilamentSpool, SpoolRetireOutcome } from '../../../api/generated/models';
import { mountPrinterSpool, unmountPrinterSpool } from '../../../api/generated/printing/printing';
import { FuzzySelectField } from '../../../app/components/FuzzyComboBox';
import { formatDate } from '../../../app/dateTime';
import { DecimalField } from '../../../app/DecimalField';
import { decimalNumber, decimalText, decimalValidator } from '../../../app/decimalInput';
import { isTaken } from '../../machines/filamentModel';
import { formatGrams, formatSigned, toDecimal } from '../components/inventoryShared';
import { remainingOf } from '../components/spoolShared';
import { machineLogbookKeys, materialQuery } from '../queries';
import { useNotify } from '../shared/toasts';
import { allSpoolsQuery, spoolErrorMessage, spoolUpdateBody, useRefreshInventory } from '../spoolData';
import { FormButtons } from './FormDialog';
import { slotLabel, usePrinterSlots } from './usePrinterSlots';

type FormProps = { spool: FilamentSpool; onClose: () => void };

/** Above this much filament on record it is worth weighing a spool that is said to be used up. */
const WEIGH_HINT_G = 50;

/** Weighs a spool: the weight on the scale less the empty spool is what is left; the difference is booked as a count. */
export function WeighForm({ spool, onClose }: FormProps) {
  const notify = useNotify();
  const refresh = useRefreshInventory();
  // The spool of the moment the form opened, so that a change in between is not overwritten.
  const [opened] = useState(spool);
  const material = useQuery(materialQuery(spool.materialId));
  const { control, handleSubmit } = useForm<{ gross: string; tare: string }>({
    defaultValues: { gross: '', tare: decimalText(spool.tareWeightG) },
  });
  const values = useWatch({ control });
  const gross = decimalNumber(values.gross);
  const tare = decimalNumber(values.tare) ?? 0;
  const net = gross == null ? null : gross - tare;
  const recorded = remainingOf(opened);
  const save = useMutation({
    mutationFn: async ({ left, version }: { left: number; version: number }) => {
      const kept = tare === Number(opened.tareWeightG ?? 0);
      // The weight of the empty spool is remembered for the next time.
      const current = kept
        ? opened
        : await updateFilamentSpool(opened.id, spoolUpdateBody(opened, { tareWeightG: toDecimal(tare) }));
      if (left === recorded) return;
      await correctFilamentSpoolStock(opened.id, {
        physicalQuantity: toDecimal(left),
        reason: 'inventory_count',
        occurredAt: new Date().toISOString(),
        expectedInventoryVersion: version,
        expectedSpoolVersion: current.version,
      });
    },
    onSuccess: async (_done, { left }) => {
      notify({ kind: 'success', title: `${opened.displayId} weighed`, subtitle: `${formatGrams(left)} left` });
      onClose();
      await refresh();
    },
    onError: () => void refresh(),
  });
  const submit = handleSubmit(() => {
    if (net != null && material.data) save.mutate({ left: net, version: material.data.inventoryVersion });
  });
  return (
    <form
      className="inv-book"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="inv-book__two">
        <Controller
          control={control}
          name="gross"
          rules={{
            validate: (value, all) => {
              const valid = decimalValidator({ requiredMessage: 'Enter the weight on the scale.' })(value);
              if (valid !== true) return valid;
              return (decimalNumber(value) ?? 0) >= (decimalNumber(all.tare) ?? 0) || 'Less than the empty spool.';
            },
          }}
          render={({ field, fieldState }) => (
            <DecimalField
              id="weigh-gross"
              labelText="On the scale in g"
              value={field.value}
              onChange={field.onChange}
              invalid={fieldState.invalid}
              invalidText={fieldState.error?.message}
            />
          )}
        />
        <Controller
          control={control}
          name="tare"
          rules={{ validate: decimalValidator({ optional: true }) }}
          render={({ field, fieldState }) => (
            <DecimalField
              id="weigh-tare"
              labelText="Empty spool in g"
              value={field.value}
              onChange={field.onChange}
              invalid={fieldState.invalid}
              invalidText={fieldState.error?.message}
            />
          )}
        />
      </div>
      <p className="inv-note" aria-live="polite">
        {net != null && net >= 0 ? (
          <>
            {formatGrams(net)} left
            <span>{net === recorded ? 'As on record' : formatSigned(net - recorded, 'g')}</span>
          </>
        ) : (
          `On record: ${formatGrams(recorded)}`
        )}
      </p>
      {save.isError && <p className="inv-problem">Not saved. {spoolErrorMessage(save.error)}</p>}
      <FormButtons>
        <Button kind="secondary" size="md" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="md" disabled={save.isPending || !material.data}>
          Save weight
        </Button>
      </FormButtons>
    </form>
  );
}

const STORAGE = '';

/** Puts a spool into a slot of a printer or back into storage. What is mounted there comes out. */
export function MoveForm({ spool, onClose }: FormProps) {
  const notify = useNotify();
  const refresh = useRefreshInventory();
  const printers = usePrinterSlots(undefined);
  const now = spool.mountedOn?.slotId ?? STORAGE;
  const [target, setTarget] = useState<string>(now);
  const rows = printers.flatMap((printer) => printer.rows.map((row) => ({ printer, row })));
  const chosen = rows.find(({ row }) => row.id === target);
  const other = target !== now && chosen ? chosen.row.slot : undefined;
  const move = useMutation({
    mutationFn: async () => {
      if (target === STORAGE) return unmountPrinterSpool(now);
      if (other && isTaken(other)) await unmountPrinterSpool(target);
      return mountPrinterSpool(target, { spoolId: spool.id });
    },
    onSuccess: async () => {
      notify({
        kind: 'success',
        title: target === STORAGE ? `${spool.displayId} unmounted` : `${spool.displayId} mounted`,
        subtitle: chosen ? slotLabel(chosen.printer, chosen.row) : undefined,
      });
      onClose();
      await refresh();
    },
    onError: () => void refresh(),
  });
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (target === now) onClose();
    else move.mutate();
  };
  return (
    <form className="inv-book" onSubmit={save}>
      <Select id="move-to" labelText="Where to" value={target} onChange={(event) => setTarget(event.target.value)}>
        <SelectItem value={STORAGE} text={spool.storageLocation ? `${spool.storageLocation} (storage)` : 'Storage'} />
        {printers.map((printer) => (
          <SelectItemGroup key={printer.id} label={printer.name}>
            {printer.rows.map((row) => (
              <SelectItem
                key={row.id}
                value={row.id}
                disabled={row.slot.status !== 'available' && row.id !== now}
                text={`${slotLabel(printer, row)}: ${
                  row.id === now
                    ? 'here now'
                    : (row.slot.spoolDisplayId ?? (isTaken(row.slot) ? 'customer filament' : 'free'))
                }`}
              />
            ))}
          </SelectItemGroup>
        ))}
      </Select>
      {other && isTaken(other) && (
        <p className="inv-note">{other.spoolDisplayId ?? 'The customer filament'} comes out of this slot.</p>
      )}
      {move.isError && <p className="inv-problem">Not moved. {spoolErrorMessage(move.error)}</p>}
      <FormButtons>
        <Button kind="secondary" size="md" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="md" disabled={move.isPending}>
          Move
        </Button>
      </FormButtons>
    </form>
  );
}

/** Retires a spool: it ran empty, or the rest was thrown away. It goes to the recycle bin and its label is free again. */
export function RetireForm({ spool, onClose, onRetired }: FormProps & { onRetired?: () => void }) {
  const notify = useNotify();
  const refresh = useRefreshInventory();
  const remaining = remainingOf(spool);
  const [outcome, setOutcome] = useState<SpoolRetireOutcome>('empty');
  const retire = useMutation({
    mutationFn: () => retireFilamentSpool(spool.id, { expectedVersion: spool.version, outcome }),
    onSuccess: async () => {
      notify({ kind: 'success', title: `${spool.displayId} retired`, subtitle: 'It is in the recycle bin.' });
      onRetired?.();
      onClose();
      await refresh();
    },
    onError: () => void refresh(),
  });
  return (
    <form
      className="inv-book"
      onSubmit={(event) => {
        event.preventDefault();
        retire.mutate();
      }}
    >
      <RadioButtonGroup
        legendText="What happened to it?"
        name="retire-outcome"
        orientation="vertical"
        valueSelected={outcome}
        onChange={(value) => setOutcome(value as SpoolRetireOutcome)}
      >
        <RadioButton id="retire-outcome-empty" value="empty" labelText="It ran empty" />
        <RadioButton
          id="retire-outcome-discarded"
          value="discarded"
          disabled={remaining <= 0}
          labelText="The rest was thrown away"
        />
      </RadioButtonGroup>
      {remaining > 0 && (
        <p className="inv-note">
          {remaining > WEIGH_HINT_G && <WarningAltFilled aria-hidden="true" />}
          {remaining > WEIGH_HINT_G
            ? `Still ${formatGrams(remaining)} on record. If there is some left, weigh it instead.`
            : outcome === 'empty'
              ? `The last ${formatGrams(remaining)} are booked as used.`
              : `The last ${formatGrams(remaining)} are written off.`}
        </p>
      )}
      {retire.isError && (
        <p className="inv-problem">{spoolErrorMessage(retire.error, 'The spool could not be retired.')}</p>
      )}
      <FormButtons>
        <Button kind="secondary" size="md" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" kind="danger" size="md" disabled={retire.isPending}>
          Retire spool
        </Button>
      </FormButtons>
    </form>
  );
}

const printsQuery = (spoolId: string) => ({
  queryKey: [...machineLogbookKeys.all, 'spool-prints', spoolId] as const,
  queryFn: () => listFilamentSpoolPrints(spoolId),
});
/** The server moves at most this many prints at once. */
const MOST = 50;

/** Books prints of a spool on another one, for when the wrong one was mounted. */
export function RebookForm({ spool, onClose }: FormProps) {
  const notify = useNotify();
  const refresh = useRefreshInventory();
  const prints = useQuery(printsQuery(spool.id));
  const spools = useQuery(allSpoolsQuery({ lifecycle: 'active' }));
  const [runs, setRuns] = useState<string[]>([]);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const others = (spools.data ?? []).filter((item) => item.id !== spool.id);
  const target = others.find((item) => item.id === targetId);
  const chosen = (prints.data?.items ?? []).filter((print) => runs.includes(print.runId));
  const sum = chosen.reduce((total, print) => total + Number(print.quantityG), 0);
  const short = target !== undefined && remainingOf(target) < sum;
  const rebook = useMutation({
    mutationFn: (targetSpoolId: string) =>
      rebookFilamentSpoolPrints(spool.id, { runIds: chosen.map((print) => print.runId), targetSpoolId }),
    onSuccess: async () => {
      notify({ kind: 'success', title: `${formatGrams(sum)} rebooked`, subtitle: `Now on ${target?.displayId}` });
      onClose();
      await refresh();
    },
    onError: () => void refresh(),
  });
  if (prints.isError) return <p className="inv-problem">The prints could not be loaded.</p>;
  if (!prints.data) return <SkeletonText paragraph lineCount={4} />;
  return (
    <form
      className="inv-book"
      onSubmit={(event) => {
        event.preventDefault();
        if (!target || chosen.length === 0 || short) setTried(true);
        else rebook.mutate(target.id);
      }}
    >
      <fieldset className="inv-prints">
        <legend>Which prints used another spool?</legend>
        {prints.data.items.length === 0 && <p className="inv-quiet">No print is booked on this spool.</p>}
        {prints.data.items.map((print) => (
          <Checkbox
            key={print.runId}
            id={`rebook-${print.runId}`}
            checked={runs.includes(print.runId)}
            disabled={!runs.includes(print.runId) && runs.length >= MOST}
            onChange={(_event, { checked }) =>
              setRuns((before) => (checked ? [...before, print.runId] : before.filter((id) => id !== print.runId)))
            }
            labelText={
              <span className="inv-prints__line">
                <span>
                  {[formatDate(print.printedAt), print.machineJobDisplayId ?? print.runDisplayId, print.fileName]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <b>{formatGrams(print.quantityG)}</b>
              </span>
            }
          />
        ))}
      </fieldset>
      {tried && chosen.length === 0 && <p className="inv-problem">Choose at least one print.</p>}
      <FuzzySelectField
        autoAlign
        id="rebook-target"
        titleText="Book them on"
        placeholder="Search spools"
        options={others.map((item) => ({ id: item.id, label: `${item.materialName}, ${item.displayId}` }))}
        value={targetId}
        onChange={setTargetId}
        invalid={short || (tried && !target)}
        invalidText={
          short ? `Only ${formatGrams(remainingOf(target))} are on record there. Weigh it first.` : 'Choose a spool.'
        }
      />
      {target && (
        <p className="inv-quiet">
          {target.materialId === spool.materialId
            ? 'The same article, so the price of the jobs stays.'
            : `The jobs then use ${target.materialName} and get its price. Finalized orders stay as they are.`}
        </p>
      )}
      {rebook.isError && <p className="inv-problem">Not rebooked. {spoolErrorMessage(rebook.error)}</p>}
      <FormButtons>
        <Button kind="secondary" size="md" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="md" disabled={rebook.isPending}>
          {sum > 0 ? `Rebook ${formatGrams(sum)}` : 'Rebook'}
        </Button>
      </FormButtons>
    </form>
  );
}
