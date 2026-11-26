import {
  Button,
  ContentSwitcher,
  InlineNotification,
  NumberInput,
  RadioTile,
  Switch,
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
import { useState } from 'react';
import { MaterialPicker, SelectedMaterial } from './MaterialPicker';
import type { PickedMaterial } from './materials';
import { outcomeLabels, whenLabels, type ManualRun, type Outcome, type When } from './manualRun';
import { TimePad } from './TimePad';
import { clockToDigits, digitsToClock } from './timeDigits';
import { useProto } from './protoState';

type Step = 'when' | 'time' | 'outcome' | 'material' | 'amount';

const stepTitles: Record<Step, string> = {
  when: 'When does it run?',
  time: 'Start and duration',
  outcome: 'How did it go?',
  material: 'Which material?',
  amount: 'How much was used?',
};

const dayOptions = [
  { name: 'today', text: 'Today', offset: 0 },
  { name: 'yesterday', text: 'Yesterday', offset: 1 },
  { name: 'two-days', text: '2 days ago', offset: 2 },
];

function roundedHourAgo() {
  const date = new Date(Date.now() - 3_600_000);
  date.setMinutes(Math.floor(date.getMinutes() / 5) * 5);
  return date;
}

/**
 * A run entered by hand, in steps like the job wizard around it and with the app's run fields: it either starts now
 * (how long it runs, no outcome yet) or is already done (start day and time, duration, outcome). Times are typed on
 * an on-screen number pad. Then the material (the app's material picker, limited to the machine's process, with the
 * recipient's own material) and the amount, with the spool (required) for filament from stock. Tapping a tile moves on.
 */
export function ManualRunForm({
  process,
  onAdd,
  firstBackLabel = 'Cancel',
  finishLabel = 'Add run',
  onCancel,
}: {
  /** The Back button's text on the first step, which leaves the form. */
  firstBackLabel?: string;
  /** The last step's button text. */
  finishLabel?: string;
  /** The machine's process, e.g. "3D printing". */
  process?: string;
  onAdd: (run: ManualRun) => void;
  onCancel: () => void;
}) {
  const { spools } = useProto();
  const [step, setStep] = useState<Step>('when');
  const [when, setWhen] = useState<When | null>(null);
  const [dayOffset, setDayOffset] = useState(0);
  const [startDigits, setStartDigits] = useState(() => clockToDigits(roundedHourAgo()));
  const [durationDigits, setDurationDigits] = useState('100');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [material, setMaterial] = useState<PickedMaterial | null>(null);
  const [quantity, setQuantity] = useState(0);
  const [spoolId, setSpoolId] = useState<string | null>(null);

  // A run that starts now has no outcome yet, so it skips that step.
  const steps: Step[] =
    when === 'now' ? ['when', 'time', 'material', 'amount'] : ['when', 'time', 'outcome', 'material', 'amount'];
  const index = steps.indexOf(step);
  const duration = digitsToClock(durationDigits);
  const total = duration.hours * 60 + duration.minutes;
  const start = digitsToClock(startDigits);
  const startsAt = new Date();
  if (when === 'past') {
    startsAt.setDate(startsAt.getDate() - dayOffset);
    startsAt.setHours(start.hours, start.minutes, 0, 0);
  }
  const startInvalid =
    when !== 'past'
      ? undefined
      : start.hours > 23 || start.minutes > 59
        ? 'Not a valid time.'
        : startsAt.getTime() > Date.now()
          ? 'Lies in the future.'
          : undefined;
  const durationInvalid = duration.minutes > 59 ? 'Minutes go up to 59.' : total <= 0 ? 'Longer than zero.' : undefined;
  const unit = material?.kind === 'stock' ? material.item.unit : 'g';
  const materialSpools =
    material?.kind === 'stock' ? spools.filter((spool) => spool.articleId === material.item.id) : [];
  // Filament from stock is always consumed from a spool, so the spool must be chosen.
  const needsSpool = material?.kind === 'stock' && material.item.processes.includes('3D printing');
  const canGoOn: Record<Step, boolean> = {
    when: when !== null,
    time: !startInvalid && !durationInvalid,
    outcome: outcome !== null,
    material: material !== null,
    amount: quantity > 0 && (!needsSpool || spoolId !== null),
  };

  function next() {
    const following = steps[index + 1];
    if (following) setStep(following);
  }

  function back() {
    const previous = steps[index - 1];
    if (previous) setStep(previous);
    else onCancel();
  }

  function add() {
    if (!when || !material) return;
    onAdd({
      id: `m-${Date.now()}`,
      when,
      startsAt: when === 'now' ? new Date() : startsAt,
      minutes: total,
      outcome: when === 'now' ? null : outcome,
      material,
      quantity,
      spoolId,
    });
  }

  return (
    <div className="proto-manualrun">
      <div className="proto-manualrun__body">
        <p className="proto-manualrun__eyebrow">
          Run · step {index + 1} of {steps.length}
        </p>
        <h1 className="tablet-identify__title">{stepTitles[step]}</h1>

        {step === 'when' && (
          <TileGroup
            className="proto-manualrun__outcome"
            legend="When"
            name="manual-when"
            valueSelected={when ?? undefined}
            onChange={(value) => {
              setWhen(value as When);
              setStep('time');
            }}
          >
            {(Object.keys(whenLabels) as When[]).map((key) => (
              <RadioTile key={key} id={`manual-when-${key}`} value={key}>
                {whenLabels[key]}
              </RadioTile>
            ))}
          </TileGroup>
        )}

        {step === 'time' && (
          <>
            {when === 'past' && (
              <ContentSwitcher
                size="lg"
                selectedIndex={dayOffset}
                onChange={({ index: picked }) => setDayOffset(picked ?? 0)}
              >
                {dayOptions.map((day) => (
                  <Switch key={day.name} name={day.name} text={day.text} />
                ))}
              </ContentSwitcher>
            )}
            <TimePad
              name="manual-time"
              fields={[
                ...(when === 'past'
                  ? [
                      {
                        id: 'start',
                        label: 'Started at',
                        digits: startDigits,
                        kind: 'clock' as const,
                        invalid: startInvalid,
                        onChange: setStartDigits,
                      },
                    ]
                  : []),
                {
                  id: 'duration',
                  label: when === 'now' ? 'Runs for' : 'Duration',
                  digits: durationDigits,
                  kind: 'duration' as const,
                  invalid: durationInvalid,
                  onChange: setDurationDigits,
                },
              ]}
            />
          </>
        )}

        {step === 'outcome' && (
          <TileGroup
            className="proto-manualrun__outcome"
            legend="Outcome"
            name="manual-outcome"
            valueSelected={outcome ?? undefined}
            onChange={(value) => {
              setOutcome(value as Outcome);
              next();
            }}
          >
            {(Object.keys(outcomeLabels) as Outcome[]).map((key) => (
              <RadioTile key={key} id={`manual-outcome-${key}`} value={key}>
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
              process={process}
              onPick={(picked) => {
                setMaterial(picked);
                setSpoolId(null);
                next();
              }}
            />
          ))}

        {step === 'amount' && material && (
          <>
            <SelectedMaterial
              picked={material}
              onChange={() => {
                setMaterial(null);
                setStep('material');
              }}
            />
            <NumberInput
              id="manual-quantity"
              size="lg"
              label={`Used (${unit})`}
              helperText={unit === 'g' ? 'Weigh the spool or take the slicer’s estimate.' : undefined}
              min={0}
              step={unit === 'g' ? 5 : unit === 'm²' ? 0.05 : 1}
              value={quantity}
              onChange={(_event, { value }) => setQuantity(Number(value) || 0)}
            />
            {needsSpool && materialSpools.length === 0 && (
              <InlineNotification
                kind="warning"
                lowContrast
                hideCloseButton
                title="No spool of this material"
                subtitle="Create the spool under Machines & spools first, or choose another material."
              />
            )}
            {needsSpool && materialSpools.length > 0 && (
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
                    {materialSpools.map((spool) => (
                      <TableRow
                        key={spool.id}
                        isSelected={spool.id === spoolId}
                        className="proto-persontable__row"
                        onClick={() => setSpoolId(spool.id)}
                      >
                        <TableSelectRow
                          radio
                          id={`manual-spool-${spool.id}`}
                          name="manual-spool"
                          checked={spool.id === spoolId}
                          ariaLabel={`Select ${spool.id}`}
                          onSelect={() => setSpoolId(spool.id)}
                        />
                        <TableCell>{spool.id}</TableCell>
                        <TableCell>{spool.remainingG} g</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </>
        )}
      </div>

      <div className="proto-wizard__nav">
        <Button kind="secondary" size="xl" renderIcon={ArrowLeft} onClick={back}>
          {index === 0 ? firstBackLabel : 'Back'}
        </Button>
        {step === 'amount' ? (
          <Button size="xl" renderIcon={Checkmark} disabled={!canGoOn.amount} onClick={add}>
            {finishLabel}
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
