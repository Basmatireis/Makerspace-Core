import {
  Button,
  NumberInput,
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
import { useState } from 'react';
import { MaterialPicker, SelectedMaterial } from './MaterialPicker';
import type { PickedMaterial } from './materials';
import { outcomeLabels, type ManualRun, type Outcome } from './manualRun';
import { useProto } from './protoState';

const steps = ['outcome', 'time', 'material', 'amount'] as const;
type Step = (typeof steps)[number];

const stepTitles: Record<Step, string> = {
  outcome: 'How did it go?',
  time: 'How long did it run?',
  material: 'Which material?',
  amount: 'How much was used?',
};

/**
 * A run entered by hand, in steps like the job wizard around it: how it ended, how long it ran (or still runs), the
 * material (the app's material picker, limited to the machine's process, with the recipient's own material) and the
 * amount, with the spool for filament from stock. Tapping an outcome or a material moves on by itself.
 */
export function ManualRunForm({
  process,
  onAdd,
  firstBackLabel = 'Cancel',
  onCancel,
}: {
  /** The Back button's text on the first step, which leaves the form. */
  firstBackLabel?: string;
  /** The machine's process, e.g. "3D printing". */
  process?: string;
  onAdd: (run: ManualRun) => void;
  onCancel: () => void;
}) {
  const { spools } = useProto();
  const [step, setStep] = useState<Step>('outcome');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [hours, setHours] = useState(1);
  const [minutes, setMinutes] = useState(0);
  const [material, setMaterial] = useState<PickedMaterial | null>(null);
  const [quantity, setQuantity] = useState(0);
  const [spoolId, setSpoolId] = useState<string | null>(null);

  const index = steps.indexOf(step);
  const total = hours * 60 + minutes;
  const unit = material?.kind === 'stock' ? material.item.unit : 'g';
  const materialSpools =
    material?.kind === 'stock' ? spools.filter((spool) => spool.articleId === material.item.id) : [];
  const canGoOn: Record<Step, boolean> = {
    outcome: outcome !== null,
    time: total > 0,
    material: material !== null,
    amount: quantity > 0,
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
    if (!outcome || !material) return;
    onAdd({ id: `m-${Date.now()}`, minutes: total, outcome, material, quantity, spoolId });
  }

  return (
    <div className="proto-manualrun">
      <div className="proto-manualrun__body">
        <p className="proto-manualrun__eyebrow">
          Manual run · step {index + 1} of {steps.length}
        </p>
        <p className="proto-menu__title">{stepTitles[step]}</p>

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

        {step === 'time' && (
          <div className="proto-manualrun__time">
            <NumberInput
              id="manual-hours"
              size="lg"
              label={outcome === 'running' ? 'Time left: hours' : 'Hours'}
              min={0}
              max={99}
              value={hours}
              onChange={(_event, { value }) => setHours(Number(value) || 0)}
            />
            <NumberInput
              id="manual-minutes"
              size="lg"
              label="Minutes"
              min={0}
              max={59}
              step={5}
              value={minutes}
              onChange={(_event, { value }) => setMinutes(Number(value) || 0)}
            />
          </div>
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
            {materialSpools.length > 0 && (
              <TableContainer
                title="Spool (optional)"
                description="Which spool it came from, for its remaining amount."
              >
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
                        onClick={() => setSpoolId(spool.id === spoolId ? null : spool.id)}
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
            Add run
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
