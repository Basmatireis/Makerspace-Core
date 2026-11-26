import { Button, ProgressIndicator, ProgressStep, TextArea, TextInput } from '@carbon/react';
import { ArrowLeft, ArrowRight, Checkmark } from '@carbon/icons-react';
import { useState } from 'react';
import { PersonTable } from './PersonTable';
import { MachineTable } from './MachineTable';
import { ManualRunForm } from './ManualRunForm';
import { describeManualRun, type ManualRun } from './manualRun';
import { useProto } from './protoState';
import type { Nav } from './screens';

const steps = ['recipient', 'operator', 'process', 'details', 'run', 'summary'] as const;
type Step = (typeof steps)[number];

const stepLabels: Record<Step, string> = {
  recipient: 'Recipient',
  operator: 'Operator',
  process: 'Machine',
  details: 'Details',
  run: 'Run',
  summary: 'Confirm',
};

const stepTitles: Record<Step, string> = {
  recipient: 'Who is it for?',
  operator: 'Who runs it?',
  process: 'Which machine?',
  details: 'What is it?',
  run: 'Run',
  summary: 'Check and create',
};

/**
 * New job as a touch wizard: one question per step, large tiles instead of dropdowns, and tapping a tile in a
 * single-choice step moves on by itself. Recipient and operator come first, one step each; a summary of everything comes before Create job.
 */
export function NewJob({ nav }: { nav: Nav }) {
  const { createJob } = useProto();
  const [step, setStep] = useState<Step>('recipient');
  const [recipient, setRecipient] = useState<{ id: string; name: string } | null>(null);
  const [process, setProcess] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  // Exactly one manual run per job, entered in the run step.
  const [manualRun, setManualRun] = useState<ManualRun | null>(null);
  const [creatorId, setCreatorId] = useState<string | null>(null);
  const [creatorName, setCreatorName] = useState('');

  const index = steps.indexOf(step);

  const canGoOn: Record<Step, boolean> = {
    recipient: Boolean(recipient),
    operator: Boolean(creatorId),
    process: Boolean(process),
    details: title.trim().length > 0,
    // A job without any run has nothing to bill, so at least one run is needed.
    run: manualRun !== null,
    summary: true,
  };

  function next() {
    const following = steps[index + 1];
    if (following) setStep(following);
  }

  function back() {
    const previous = steps[index - 1];
    if (previous) setStep(previous);
  }

  function create() {
    if (!recipient) return;
    createJob([]);
    nav.go({
      kind: 'done',
      title: 'Job created',
      text: `Job created for ${recipient.name}. Jobs are not listed on this tablet.`,
      primary: { label: 'New job', screen: { kind: 'new-job' } },
      secondary: { label: 'Back to staff menu', screen: { kind: 'staff-menu' } },
    });
  }

  return (
    <div className="proto-page proto-wizard">
      <ProgressIndicator currentIndex={index} spaceEqually aria-label="New job progress">
        {steps.map((key) => (
          <ProgressStep key={key} label={stepLabels[key]} />
        ))}
      </ProgressIndicator>

      {/* The run step's own sub-steps bring their heading. */}
      {step !== 'run' && <h1 className="tablet-identify__title">{stepTitles[step]}</h1>}

      {step === 'recipient' && (
        <PersonTable
          id="job-recipient"
          title="Recipient"
          presentFirst
          selectedId={recipient?.id ?? null}
          onSelect={(id, name) => setRecipient({ id, name })}
        />
      )}

      {step === 'operator' && (
        <PersonTable
          id="job-operator"
          title="Operator"
          presentFirst
          selectedId={creatorId}
          onSelect={(id, name) => {
            setCreatorId(id);
            setCreatorName(name);
          }}
        />
      )}

      {step === 'process' && <MachineTable selected={process} onSelect={setProcess} />}

      {step === 'details' && (
        <div className="proto-form">
          <TextInput
            id="job-title"
            size="lg"
            labelText="Title"
            placeholder="e.g. Phone stand, 2 pieces"
            autoComplete="off"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <TextArea
            id="job-notes"
            labelText="Notes (optional)"
            rows={4}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>
      )}

      {step === 'run' &&
        (manualRun ? (
          <div className="proto-manualrun__item">
            <span className="proto-run__text">
              <span className="proto-run__file">Manual run</span>
              <span className="proto-run__meta">{describeManualRun(manualRun)}</span>
            </span>
            <Button kind="ghost" size="lg" onClick={() => setManualRun(null)}>
              Change
            </Button>
          </div>
        ) : (
          <div className="proto-runs">
            <ManualRunForm
              process={process?.split(' · ')[0]}
              firstBackLabel="Back"
              finishLabel="Next"
              onCancel={() => setStep('details')}
              onAdd={(run) => {
                setManualRun(run);
                setStep('summary');
              }}
            />
          </div>
        ))}

      {step === 'summary' && (
        <dl className="proto-wizard__summary">
          <dt>Recipient</dt>
          <dd>{recipient?.name}</dd>
          <dt>Machine</dt>
          <dd>{process}</dd>
          <dt>Title</dt>
          <dd>{title.trim()}</dd>
          {notes.trim() && (
            <>
              <dt>Notes</dt>
              <dd>{notes.trim()}</dd>
            </>
          )}
          <dt>Run</dt>
          <dd>{manualRun ? describeManualRun(manualRun) : '—'}</dd>
          <dt>Operator</dt>
          <dd>{creatorName}</dd>
        </dl>
      )}

      {!(step === 'run' && !manualRun) && (
        <div className="proto-wizard__nav">
          <Button kind="secondary" size="xl" renderIcon={ArrowLeft} disabled={index === 0} onClick={back}>
            Back
          </Button>
          {step === 'summary' ? (
            <Button size="xl" renderIcon={Checkmark} onClick={create}>
              Create job
            </Button>
          ) : (
            <Button size="xl" renderIcon={ArrowRight} disabled={!canGoOn[step]} onClick={next}>
              Next
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
