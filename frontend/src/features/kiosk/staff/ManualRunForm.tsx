import {
  Button,
  InlineLoading,
  InlineNotification,
  RadioTile,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableSelectRow,
  TileGroup,
} from '@carbon/react';
import { ArrowLeft, ArrowRight, Checkmark } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { TerminalStaffMaterialCatalog, TerminalStaffRun } from '../../../api/generated/models';
import { formatQuantity } from '../../machinelogbook/shared/format';
import { spoolShortageText } from '../../machinelogbook/shared/spoolShortage';
import { AmountPad } from './AmountPad';
import {
  draftFromRun,
  materialUnit,
  needsSpool,
  outcomeLabels,
  whenLabels,
  type ManualRunDraft,
  type Outcome,
  type PickedMaterial,
  type When,
} from './manualRun';
import { MaterialPicker, SelectedMaterial } from './MaterialPicker';
import { kioskMaterialsQuery } from './queries';
import { TimePad } from './TimePad';
import {
  amountToDecimal,
  clockToDigits,
  digitsToClock,
  fitStartDigits,
  minutesToDigits,
  roundedHourAgo,
  startFromDigits,
} from './timeDigits';

type Step = 'when' | 'time' | 'outcome' | 'material' | 'amount';

const stepTitles: Record<Step, string> = {
  when: 'When does it run?',
  time: 'Start and duration',
  outcome: 'How did it go?',
  material: 'Which material?',
  amount: 'How much was used?',
};

interface ManualRunFormProps {
  machineId: string;
  /** A stored run to change; the form starts with its values. */
  initial?: TerminalStaffRun;
  /** The Back button's text on the first step, which leaves the form. */
  firstBackLabel?: string;
  /** The last step's button text. */
  finishLabel?: string;
  /** Shown while the finished run is being saved. */
  busy?: boolean;
  onDone: (run: ManualRunDraft) => void;
  onCancel: () => void;
}

/**
 * A run entered by hand, in steps like the job wizard around it: it either starts now (how long it runs, no outcome
 * yet) or is already done (start, duration, outcome; the start never lets the run end in the future). Times are typed
 * on the on-screen number pad. Then the material (the app's picker for the machine's process, with the recipient's
 * own material) and the amount, with the spool (required) for filament from stock. Tapping a tile moves on.
 */
export function ManualRunForm(props: ManualRunFormProps) {
  const catalog = useQuery(kioskMaterialsQuery(props.machineId));
  if (catalog.isPending) return <InlineLoading description="Loading material…" />;
  if (catalog.isError)
    return (
      <InlineNotification
        kind="error"
        lowContrast
        hideCloseButton
        title="Material could not be loaded"
        subtitle="Go back and try again."
      />
    );
  return <RunSteps {...props} catalog={catalog.data} />;
}

function RunSteps({
  machineId,
  initial,
  firstBackLabel = 'Cancel',
  finishLabel = 'Add run',
  busy = false,
  onDone,
  onCancel,
  catalog,
}: ManualRunFormProps & { catalog: TerminalStaffMaterialCatalog }) {
  const [start] = useState(() => (initial ? draftFromRun(initial, catalog) : {}));
  const [step, setStep] = useState<Step>('when');
  const [when, setWhen] = useState<When | null>(start.when ?? null);
  const [startDigits, setStartDigits] = useState(() => clockToDigits(start.startsAt ?? roundedHourAgo()));
  const [durationDigits, setDurationDigits] = useState(() => (start.minutes ? minutesToDigits(start.minutes) : '100'));
  const [outcome, setOutcome] = useState<Outcome | null>(start.outcome ?? null);
  const [material, setMaterial] = useState<PickedMaterial | null>(start.material ?? null);
  const [amount, setAmount] = useState(start.amount ?? '');
  const [spoolId, setSpoolId] = useState<string | null>(start.spool?.id ?? null);

  // A run that starts now has no outcome yet, so it skips that step.
  const steps: Step[] =
    when === 'now' ? ['when', 'time', 'material', 'amount'] : ['when', 'time', 'outcome', 'material', 'amount'];
  const index = steps.indexOf(step);
  const duration = digitsToClock(durationDigits);
  const total = duration.hours * 60 + duration.minutes;
  const clock = digitsToClock(startDigits);
  // No day to pick: a start time later than now means yesterday, and the start moves back on its own whenever
  // start plus duration would end in the future.
  const startsAt = startFromDigits(startDigits);
  const startsYesterday = startsAt.getDate() !== new Date().getDate();
  const startInvalid = when === 'past' && (clock.hours > 23 || clock.minutes > 59) ? 'Not a valid time.' : undefined;
  const durationInvalid = duration.minutes > 59 ? 'Minutes go up to 59.' : total <= 0 ? 'Longer than zero.' : undefined;
  const unit = material ? materialUnit(material) : '';
  const spools =
    material?.kind === 'stock' ? catalog.spools.filter((spool) => spool.materialId === material.material.id) : [];
  const spoolRequired = needsSpool(material);
  const spool = spools.find((item) => item.id === spoolId) ?? null;
  const shortage = spool
    ? spoolShortageText(
        amountToDecimal(amount),
        spool.remainingQuantity,
        unit,
        start.spool?.id === spool.id ? (amountToDecimal(start.amount ?? '') ?? undefined) : undefined,
      )
    : undefined;
  const canGoOn: Record<Step, boolean> = {
    when: when !== null,
    time: !startInvalid && !durationInvalid,
    outcome: outcome !== null,
    material: material !== null,
    amount: amountToDecimal(amount) !== null && (!spoolRequired || spool !== null),
  };

  function next() {
    if (step === 'time' && when === 'past') setStartDigits((current) => fitStartDigits(current, total));
    const following = steps[index + 1];
    if (following) setStep(following);
  }

  function back() {
    const previous = steps[index - 1];
    if (previous) setStep(previous);
    else onCancel();
  }

  function finish() {
    if (!when || !material) return;
    onDone({
      when,
      startsAt: when === 'now' ? new Date() : startFromDigits(fitStartDigits(startDigits, total)),
      minutes: total,
      outcome: when === 'now' ? null : outcome,
      material,
      amount,
      spool: spoolRequired ? spool : null,
    });
  }

  return (
    <div className="kiosk-staff-run">
      <div className="kiosk-staff-run__body">
        <h1 className="tablet-identify__title">
          {stepTitles[step]}
          <span className="kiosk-staff-run__eyebrow">
            {' '}
            · step {index + 1} of {steps.length}
          </span>
        </h1>

        {step === 'when' && (
          <TileGroup
            className="kiosk-staff-run__tiles"
            legend="When"
            name={`kiosk-run-when-${machineId}`}
            valueSelected={when ?? undefined}
            onChange={(value) => {
              setWhen(value as When);
              setStep('time');
            }}
          >
            {(Object.keys(whenLabels) as When[]).map((key) => (
              <RadioTile key={key} id={`kiosk-run-when-${key}`} value={key}>
                {whenLabels[key]}
              </RadioTile>
            ))}
          </TileGroup>
        )}

        {step === 'time' && (
          <TimePad
            name="kiosk-run-time"
            fields={[
              ...(when === 'past'
                ? [
                    {
                      id: 'start',
                      label: startsYesterday ? 'Started yesterday at' : 'Started today at',
                      digits: startDigits,
                      kind: 'clock' as const,
                      invalid: startInvalid,
                      onChange: setStartDigits,
                      onLeave: () => setStartDigits((current) => fitStartDigits(current, total)),
                    },
                  ]
                : []),
              {
                id: 'duration',
                label: when === 'now' ? 'Runs for' : 'Duration',
                digits: durationDigits,
                kind: 'duration' as const,
                invalid: durationInvalid,
                onChange: (digits: string) => {
                  setDurationDigits(digits);
                  const { hours, minutes } = digitsToClock(digits);
                  if (when === 'past') setStartDigits((current) => fitStartDigits(current, hours * 60 + minutes));
                },
              },
            ]}
          />
        )}

        {step === 'outcome' && (
          <TileGroup
            className="kiosk-staff-run__tiles"
            legend="Outcome"
            name="kiosk-run-outcome"
            valueSelected={outcome ?? undefined}
            onChange={(value) => {
              setOutcome(value as Outcome);
              next();
            }}
          >
            {(Object.keys(outcomeLabels) as Outcome[]).map((key) => (
              <RadioTile key={key} id={`kiosk-run-outcome-${key}`} value={key}>
                {outcomeLabels[key]}
              </RadioTile>
            ))}
          </TileGroup>
        )}

        {step === 'material' &&
          (material ? (
            <SelectedMaterial picked={material} onChange={() => setMaterial(null)} />
          ) : (
            <MaterialPicker
              catalog={catalog}
              onPick={(picked) => {
                setMaterial(picked);
                setSpoolId(null);
                next();
              }}
            />
          ))}

        {step === 'amount' && material && (
          <div className="kiosk-staff-amount">
            <div className="kiosk-staff-amount__left">
              <SelectedMaterial
                picked={material}
                onChange={() => {
                  setMaterial(null);
                  setStep('material');
                }}
              />
              {spoolRequired && spools.length === 0 && (
                <InlineNotification
                  kind="warning"
                  lowContrast
                  hideCloseButton
                  title="No spool of this material"
                  subtitle="Register the spool in the app first, or choose another material."
                />
              )}
              {spoolRequired && spools.length > 0 && (
                <TableContainer title="Spool" description="Which spool it came from; its remaining amount goes down.">
                  <Table size="xl" aria-label="Spools of this material">
                    <TableHead>
                      <TableRow>
                        <TableHeader aria-label="Select" />
                        <TableHeader>Spool</TableHeader>
                        <TableHeader>Left</TableHeader>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {spools.map((item) => (
                        <TableRow
                          key={item.id}
                          isSelected={item.id === spoolId}
                          className="kiosk-staff-table__row"
                          onClick={() => setSpoolId(item.id)}
                        >
                          <TableSelectRow
                            radio
                            id={`kiosk-run-spool-${item.id}`}
                            name="kiosk-run-spool"
                            checked={item.id === spoolId}
                            ariaLabel={`Select ${item.displayId}`}
                            onSelect={() => setSpoolId(item.id)}
                          />
                          <TableCell>{item.displayId}</TableCell>
                          <TableCell>
                            {formatQuantity(item.remainingQuantity)} {unit}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </div>
            <AmountPad
              label="Used"
              digits={amount}
              unit={unit}
              decimal={(material.kind === 'stock' ? material.material.unit : material.materialType?.unit) !== 'piece'}
              startsFresh={Boolean(initial)}
              helper={shortage ?? (unit === 'g' ? 'Weigh the spool or take the slicer’s estimate.' : undefined)}
              onChange={setAmount}
            />
          </div>
        )}
      </div>

      <div className="kiosk-staff-wizard__nav">
        <Button kind="secondary" size="xl" renderIcon={ArrowLeft} disabled={busy} onClick={back}>
          {index === 0 ? firstBackLabel : 'Back'}
        </Button>
        {step === 'amount' ? (
          <Button size="xl" renderIcon={Checkmark} disabled={!canGoOn.amount || busy} onClick={finish}>
            {busy ? 'Saving…' : finishLabel}
          </Button>
        ) : (
          <Button size="xl" renderIcon={ArrowRight} disabled={!canGoOn[step]} onClick={next}>
            Next
          </Button>
        )}
      </div>
    </div>
  );
}
