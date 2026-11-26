import { Button, ProgressIndicator, ProgressStep, SelectableTile, Tag } from '@carbon/react';
import { ArrowLeft, ArrowRight, Checkmark } from '@carbon/icons-react';
import { useState } from 'react';
import { PersonTable } from './PersonTable';
import { useProto } from './protoState';
import type { Nav } from './screens';

const statusTag = { finished: 'green', printing: 'blue', failed: 'red' } as const;

const steps = ['runs', 'recipient', 'operator'] as const;
type Step = (typeof steps)[number];
const stepLabels: Record<Step, string> = { runs: 'Runs', recipient: 'Recipient', operator: 'Operator' };
const stepTitles: Record<Step, string> = {
  runs: 'Which runs?',
  recipient: 'Who is it for?',
  operator: 'Who ran them?',
};

/**
 * Claiming recorded runs nobody has claimed yet, started from the Jobs page: pick the runs, then recipient and
 * operator like in New job. The runs become a new job that shows up in the Jobs list.
 */
export function ClaimRun({ nav }: { nav: Nav }) {
  const { runs, claimRuns } = useProto();
  const [step, setStep] = useState<Step>('runs');
  const [selected, setSelected] = useState<string[]>([]);
  const [recipient, setRecipient] = useState<{ id: string; name: string } | null>(null);
  const [operator, setOperator] = useState<{ id: string; name: string } | null>(null);
  const index = steps.indexOf(step);
  const canGoOn: Record<Step, boolean> = {
    runs: selected.length > 0,
    recipient: recipient !== null,
    operator: operator !== null,
  };

  return (
    <div className="proto-page proto-wizard">
      <ProgressIndicator currentIndex={index} spaceEqually aria-label="Claim runs progress">
        {steps.map((key) => (
          <ProgressStep key={key} label={stepLabels[key]} />
        ))}
      </ProgressIndicator>
      <h1 className="tablet-identify__title">{stepTitles[step]}</h1>

      {step === 'runs' &&
        (runs.length === 0 ? (
          <p className="tablet-home__lead">No unassigned runs.</p>
        ) : (
          <div className="proto-runs proto-claim__runs">
            {runs.map((run) => (
              <SelectableTile
                key={run.id}
                id={`run-${run.id}`}
                className="proto-run"
                selected={selected.includes(run.id)}
                onChange={(_event, value) =>
                  setSelected((current) => (value ? [...current, run.id] : current.filter((id) => id !== run.id)))
                }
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
        ))}

      {step === 'recipient' && (
        <PersonTable
          id="claim-recipient"
          title="Recipient"
          presentFirst
          selectedId={recipient?.id ?? null}
          onSelect={(id, name) => setRecipient({ id, name })}
        />
      )}

      {step === 'operator' && (
        <PersonTable
          id="claim-operator"
          title="Operator"
          presentFirst
          selectedId={operator?.id ?? null}
          onSelect={(id, name) => setOperator({ id, name })}
        />
      )}

      <div className="proto-wizard__nav">
        <Button
          kind="secondary"
          size="xl"
          renderIcon={ArrowLeft}
          onClick={() => (index === 0 ? nav.go({ kind: 'jobs' }) : setStep(steps[index - 1] ?? 'runs'))}
        >
          {index === 0 ? 'Cancel' : 'Back'}
        </Button>
        {step === 'operator' ? (
          <Button
            size="xl"
            renderIcon={Checkmark}
            disabled={!canGoOn.operator}
            onClick={() => {
              if (!recipient || !operator) return;
              claimRuns(selected, recipient, operator);
              nav.go({ kind: 'jobs' });
            }}
          >
            Claim {selected.length} {selected.length === 1 ? 'run' : 'runs'}
          </Button>
        ) : (
          <Button
            size="xl"
            renderIcon={ArrowRight}
            disabled={!canGoOn[step]}
            onClick={() => setStep(steps[index + 1] ?? step)}
          >
            Next
          </Button>
        )}
      </div>
    </div>
  );
}
