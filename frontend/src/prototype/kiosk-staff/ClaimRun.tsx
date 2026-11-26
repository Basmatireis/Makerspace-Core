import { Button, ComboBox, SelectableTile, Tag } from '@carbon/react';
import { useState } from 'react';
import type { Person, Run } from './mockData';
import { useProto } from './protoState';
import { BackToMenu } from './StaffMenu';
import { WhoStep } from './StaffAccess';
import type { Nav } from './screens';

const statusTag = { finished: 'green', printing: 'blue', failed: 'red' } as const;

export function ClaimRun({ nav }: { nav: Nav }) {
  const { runs, people, createJob } = useProto();
  const [selected, setSelected] = useState<string[]>([]);
  const [step, setStep] = useState<'runs' | 'for' | 'who'>('runs');
  const [person, setPerson] = useState<Person | null>(null);

  function toggle(run: Run, on: boolean) {
    setSelected((current) => (on ? [...current, run.id] : current.filter((id) => id !== run.id)));
  }

  const runWord = selected.length === 1 ? 'run' : 'runs';

  if (step === 'who' && person) {
    return (
      <WhoStep
        title="Who is claiming?"
        summary={`${selected.length} ${runWord} into a new job for ${person.name}.`}
        actionLabel={`Claim ${selected.length} ${runWord}`}
        onBack={() => setStep('for')}
        onConfirm={() => {
          createJob(selected);
          nav.go({
            kind: 'done',
            title: selected.length === 1 ? 'Run claimed' : 'Runs claimed',
            text: `${selected.length === 1 ? 'Run' : 'Runs'} claimed into a new job for ${person.name}.`,
            primary: { label: 'Back to staff menu', screen: { kind: 'staff-menu' } },
          });
        }}
      />
    );
  }

  if (step === 'for') {
    return (
      <div className="proto-page">
        <Button kind="ghost" size="lg" onClick={() => setStep('runs')}>
          Back to runs
        </Button>
        <h1 className="tablet-identify__title">Claim for…</h1>
        <div className="proto-form">
          <ComboBox
            id="claim-person"
            titleText="Person"
            helperText="Only people who are here"
            placeholder="Search by name"
            size="lg"
            items={people}
            itemToString={(item) => item?.name ?? ''}
            selectedItem={person}
            onChange={({ selectedItem }) => setPerson(selectedItem ?? null)}
          />
          <Button size="xl" disabled={!person} onClick={() => setStep('who')}>
            Next
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="proto-page">
      <BackToMenu nav={nav} />
      <h1 className="tablet-identify__title">Claim a run</h1>
      <p className="cds--form__helper-text">Runs are added to a new job. Existing jobs are not shown here.</p>
      {runs.length === 0 ? (
        <p className="tablet-home__lead">No unassigned runs.</p>
      ) : (
        <div className="proto-runs">
          {runs.map((run) => (
            <SelectableTile
              key={run.id}
              id={`run-${run.id}`}
              className="proto-run"
              selected={selected.includes(run.id)}
              onChange={(_event, value) => toggle(run, Boolean(value))}
            >
              <span className="proto-run__row">
                <span className="proto-thumb" aria-hidden="true" />
                <span className="proto-run__text">
                  <span className="proto-run__file">{run.file}</span>
                  <span className="proto-run__meta">
                    {run.machine} · started {run.started} · {run.duration}
                  </span>
                </span>
                <Tag type={statusTag[run.status]} size="md">
                  {run.status}
                </Tag>
              </span>
            </SelectableTile>
          ))}
        </div>
      )}
      <Button size="xl" disabled={selected.length === 0} onClick={() => setStep('for')}>
        {selected.length > 0 ? `Claim ${selected.length} selected…` : 'Claim for…'}
      </Button>
    </div>
  );
}
