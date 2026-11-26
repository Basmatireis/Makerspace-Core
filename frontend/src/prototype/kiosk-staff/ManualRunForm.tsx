import { Button, ComboBox, ContentSwitcher, NumberInput, RadioTile, Switch, TextInput, TileGroup } from '@carbon/react';
import { useState } from 'react';
import type { Spool } from './mockData';
import { articleOf, useProto } from './protoState';
import { outcomeLabels, type ManualRun, type Outcome } from './manualRun';

/**
 * A run entered by hand, the way a manual run is created in the app: how long it ran (or still runs), how it ended,
 * and the material used, either measured from a makerspace spool or the customer's own material as free text.
 */
export function ManualRunForm({ onAdd, onCancel }: { onAdd: (run: ManualRun) => void; onCancel: () => void }) {
  const { spools } = useProto();
  const [hours, setHours] = useState(1);
  const [minutes, setMinutes] = useState(0);
  const [outcome, setOutcome] = useState<Outcome>('succeeded');
  const [materialKind, setMaterialKind] = useState<'spool' | 'own'>('spool');
  const [spool, setSpool] = useState<Spool | null>(null);
  const [grams, setGrams] = useState(0);
  const [ownText, setOwnText] = useState('');

  const total = hours * 60 + minutes;
  const materialOk = materialKind === 'spool' ? Boolean(spool) && grams > 0 : ownText.trim().length > 0;

  return (
    <div className="proto-manualrun">
      <p className="proto-menu__title">Manual run</p>

      <TileGroup
        className="proto-manualrun__outcome"
        legend="How did it go?"
        name="manual-outcome"
        valueSelected={outcome}
        onChange={(value) => setOutcome(value as Outcome)}
      >
        {(Object.keys(outcomeLabels) as Outcome[]).map((key) => (
          <RadioTile key={key} id={`manual-outcome-${key}`} value={key}>
            {outcomeLabels[key]}
          </RadioTile>
        ))}
      </TileGroup>

      <div className="proto-manualrun__time">
        <NumberInput
          id="manual-hours"
          size="lg"
          label={outcome === 'running' ? 'Time left: hours' : 'Run time: hours'}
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
          <div className="proto-manualrun__time">
            <ComboBox
              id="manual-spool"
              titleText="Spool"
              placeholder="Search spool or material"
              size="lg"
              items={spools}
              itemToString={(item) => (item ? `${item.id} · ${articleOf(item.articleId)?.name ?? ''}` : '')}
              selectedItem={spool}
              onChange={({ selectedItem }) => setSpool(selectedItem ?? null)}
            />
            <NumberInput
              id="manual-grams"
              size="lg"
              label="Used (g)"
              min={0}
              step={5}
              value={grams}
              onChange={(_event, { value }) => setGrams(Number(value) || 0)}
            />
          </div>
        ) : (
          <TextInput
            id="manual-own"
            size="lg"
            labelText="What material?"
            placeholder="e.g. own PETG, about 80 g"
            value={ownText}
            onChange={(event) => setOwnText(event.target.value)}
          />
        )}
      </div>

      <div className="proto-manualrun__actions">
        <Button kind="secondary" size="lg" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          size="lg"
          disabled={total <= 0 || !materialOk}
          onClick={() =>
            onAdd({
              id: `m-${Date.now()}`,
              minutes: total,
              outcome,
              material:
                materialKind === 'spool' && spool
                  ? { kind: 'spool', spoolId: spool.id, grams }
                  : { kind: 'own', text: ownText.trim() },
            })
          }
        >
          Add run
        </Button>
      </div>
    </div>
  );
}
