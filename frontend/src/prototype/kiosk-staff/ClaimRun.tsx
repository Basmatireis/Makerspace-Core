import { Button, ProgressIndicator, ProgressStep, Tag } from '@carbon/react';
import { ArrowLeft, ArrowRight, Checkmark } from '@carbon/icons-react';
import { useState } from 'react';
import { PersonTable } from './PersonTable';
import { useProto } from './protoState';
import type { Nav } from './screens';

const statusTag = { finished: 'green', printing: 'blue', failed: 'red' } as const;

const steps = ['recipient', 'operator'] as const;
type Step = (typeof steps)[number];
const stepLabels: Record<Step, string> = { recipient: 'Recipient', operator: 'Operator' };
const stepTitles: Record<Step, string> = { recipient: 'Who is it for?', operator: 'Who ran it?' };

/**
 * Claiming one recorded run from its row on the Jobs page: recipient, then operator, like in New job. The run becomes
 * a new job that shows up in the Jobs list.
 */
export function ClaimRun({ nav, runId }: { nav: Nav; runId: string }) {
  const { runs, claimRuns } = useProto();
  const [step, setStep] = useState<Step>('recipient');
  const run = runs.find((item) => item.id === runId);
  const [recipient, setRecipient] = useState<{ id: string; name: string } | null>(null);
  const [operator, setOperator] = useState<{ id: string; name: string } | null>(null);
  const index = steps.indexOf(step);
  const canGoOn: Record<Step, boolean> = {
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

      {run && (
        <div className="proto-manualrun__item">
          <span className="proto-run__text">
            <span className="proto-run__file">{run.file}</span>
            <span className="proto-run__meta">
              {run.machine} · started {run.started} · {run.duration}
            </span>
          </span>
          <Tag type={statusTag[run.status]} size="md">
            {run.status}
          </Tag>
        </div>
      )}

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
          onClick={() => (index === 0 ? nav.go({ kind: 'jobs' }) : setStep(steps[index - 1] ?? 'recipient'))}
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
              const jobId = claimRuns([runId], recipient, operator);
              nav.go({ kind: 'job', jobId });
            }}
          >
            Claim run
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
