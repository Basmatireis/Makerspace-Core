import {
  Button,
  ContentSwitcher,
  NumberInput,
  RadioTile,
  Search,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableSelectRow,
  TextInput,
  TileGroup,
} from '@carbon/react';
import { ArrowLeft, ArrowRight, Checkmark } from '@carbon/icons-react';
import { useState } from 'react';
import { articleOf, useProto } from './protoState';
import { outcomeLabels, type ManualRun, type Outcome } from './manualRun';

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
 * material (a makerspace spool or the customer's own) and the amount. Tapping an outcome moves on by itself.
 */
export function ManualRunForm({ onAdd, onCancel }: { onAdd: (run: ManualRun) => void; onCancel: () => void }) {
  const { spools } = useProto();
  const [step, setStep] = useState<Step>('outcome');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [hours, setHours] = useState(1);
  const [minutes, setMinutes] = useState(0);
  const [materialKind, setMaterialKind] = useState<'spool' | 'own'>('spool');
  const [spoolId, setSpoolId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [grams, setGrams] = useState(0);
  const [ownText, setOwnText] = useState('');

  const index = steps.indexOf(step);
  const total = hours * 60 + minutes;
  const canGoOn: Record<Step, boolean> = {
    outcome: outcome !== null,
    time: total > 0,
    material: materialKind === 'own' || spoolId !== null,
    amount: materialKind === 'spool' ? grams > 0 : ownText.trim().length > 0,
  };
  const needle = query.trim().toLowerCase();
  const spoolRows = spools.filter((spool) =>
    `${spool.id} ${articleOf(spool.articleId)?.name ?? ''}`.toLowerCase().includes(needle),
  );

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
    if (!outcome) return;
    onAdd({
      id: `m-${Date.now()}`,
      minutes: total,
      outcome,
      material:
        materialKind === 'spool' && spoolId ? { kind: 'spool', spoolId, grams } : { kind: 'own', text: ownText.trim() },
    });
  }

  return (
    <div className="proto-manualrun">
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

      {step === 'material' && (
        <div className="proto-form">
          <ContentSwitcher
            size="lg"
            selectedIndex={materialKind === 'spool' ? 0 : 1}
            onChange={({ name }) => setMaterialKind(name === 'own' ? 'own' : 'spool')}
          >
            <Switch name="spool" text="Makerspace spool" />
            <Switch name="own" text="Own material" />
          </ContentSwitcher>
          {materialKind === 'spool' ? (
            <div className="proto-persontable">
              <Search
                id="manual-spool-search"
                size="lg"
                labelText="Search spools"
                placeholder="Search spool or material"
                value={query}
                onChange={(event) => setQuery(typeof event === 'string' ? event : event.target.value)}
              />
              <TableContainer>
                <Table size="xl" aria-label="Spools">
                  <TableHead>
                    <TableRow>
                      <TableHeader aria-label="Select" />
                      <TableHeader>Spool</TableHeader>
                      <TableHeader>Material</TableHeader>
                      <TableHeader>Left</TableHeader>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {spoolRows.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4}>No spool found.</TableCell>
                      </TableRow>
                    )}
                    {spoolRows.map((spool) => (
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
                        <TableCell>{articleOf(spool.articleId)?.name}</TableCell>
                        <TableCell>{spool.remainingG} g</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </div>
          ) : (
            <p className="cds--form__helper-text">The customer brought their own material. Describe it next.</p>
          )}
        </div>
      )}

      {step === 'amount' &&
        (materialKind === 'spool' ? (
          <NumberInput
            id="manual-grams"
            size="lg"
            label={`Used from ${spoolId ?? 'the spool'} (g)`}
            helperText="Weigh the spool or take the slicer's estimate."
            min={0}
            step={5}
            value={grams}
            onChange={(_event, { value }) => setGrams(Number(value) || 0)}
          />
        ) : (
          <TextInput
            id="manual-own"
            size="lg"
            labelText="What material and how much?"
            placeholder="e.g. own PETG, about 80 g"
            value={ownText}
            onChange={(event) => setOwnText(event.target.value)}
          />
        ))}

      <div className="proto-wizard__nav proto-manualrun__nav">
        <Button kind="secondary" size="xl" renderIcon={ArrowLeft} onClick={back}>
          {index === 0 ? 'Cancel' : 'Back'}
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
