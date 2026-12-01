import { Button, InlineNotification, ProgressIndicator, ProgressStep, TextArea, TextInput } from '@carbon/react';
import { ArrowLeft, ArrowRight, Checkmark } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { createTerminalStaffJob } from '../../../api/generated/kiosk-staff/kiosk-staff';
import type { TerminalStaffJob, TerminalStaffMachine, TerminalStaffPersonRef } from '../../../api/generated/models';
import { kioskErrorText } from './errors';
import { MachineTable } from './MachineTable';
import { describeManualRun, toRunInput, type ManualRunDraft } from './manualRun';
import { ManualRunForm } from './ManualRunForm';
import { PersonTable } from './PersonTable';
import { kioskStaffKeys } from './queries';

const steps = ['recipient', 'operator', 'machine', 'details', 'run', 'summary'] as const;
type Step = (typeof steps)[number];

const stepLabels: Record<Step, string> = {
  recipient: 'Recipient',
  operator: 'Operator',
  machine: 'Machine',
  details: 'Details',
  run: 'Run',
  summary: 'Confirm',
};

const stepTitles: Record<Step, string> = {
  recipient: 'Who is it for?',
  operator: 'Who runs it?',
  machine: 'Which machine?',
  details: 'What is it?',
  run: 'Run',
  summary: 'Check and create',
};

/**
 * New job as a touch wizard: one question per step, recipient and operator first, then machine, title and notes, the
 * job's one manual run, and a summary before Create job. The created job opens directly.
 */
export function NewJobWizard({ onCreated }: { onCreated: (job: TerminalStaffJob) => void }) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>('recipient');
  const [recipient, setRecipient] = useState<TerminalStaffPersonRef | null>(null);
  const [operator, setOperator] = useState<TerminalStaffPersonRef | null>(null);
  const [machine, setMachine] = useState<TerminalStaffMachine | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  // Exactly one manual run per new job, entered in the run step.
  const [run, setRun] = useState<ManualRunDraft | null>(null);
  const create = useMutation({
    mutationKey: kioskStaffKeys.all,
    mutationFn: () => {
      if (!recipient || !operator || !machine || !run) throw new Error('The job is not complete.');
      return createTerminalStaffJob({
        machineId: machine.id,
        title: title.trim(),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        recipientPersonId: recipient.personId,
        operatorPersonId: operator.personId,
        run: toRunInput(run),
      });
    },
    onSuccess: (job) => {
      queryClient.setQueryData(kioskStaffKeys.job(job.id), job);
      void queryClient.invalidateQueries({ queryKey: kioskStaffKeys.jobs() });
      onCreated(job);
    },
  });
  const index = steps.indexOf(step);

  const canGoOn: Record<Step, boolean> = {
    recipient: recipient !== null,
    operator: operator !== null,
    machine: machine !== null,
    details: title.trim().length > 0,
    // A job without a run has nothing to bill.
    run: run !== null,
    summary: true,
  };

  const back = () => setStep(steps[index - 1] ?? 'recipient');
  const next = () => setStep(steps[index + 1] ?? 'summary');

  return (
    <div className="kiosk-staff-page kiosk-staff-wizard">
      <ProgressIndicator currentIndex={index} spaceEqually aria-label="New job progress">
        {steps.map((key) => (
          <ProgressStep key={key} label={stepLabels[key]} />
        ))}
      </ProgressIndicator>

      {/* The run step's own sub-steps bring their heading. */}
      {step !== 'run' && <h1 className="tablet-identify__title">{stepTitles[step]}</h1>}

      {step === 'recipient' && (
        <PersonTable
          id="kiosk-job-recipient"
          title="Recipient"
          purpose="recipient"
          selectedId={recipient?.personId ?? null}
          onSelect={setRecipient}
        />
      )}

      {step === 'operator' && (
        <PersonTable
          id="kiosk-job-operator"
          title="Operator"
          purpose="operator"
          selectedId={operator?.personId ?? null}
          onSelect={setOperator}
        />
      )}

      {step === 'machine' && (
        <MachineTable
          selectedId={machine?.id ?? null}
          onSelect={(picked) => {
            // Material belongs to the machine's process, so a new machine starts the run again.
            if (picked.id !== machine?.id) setRun(null);
            setMachine(picked);
          }}
        />
      )}

      {step === 'details' && (
        <div className="kiosk-staff-form">
          <TextInput
            id="kiosk-job-title"
            size="lg"
            labelText="Title"
            placeholder="e.g. Phone stand, 2 pieces"
            autoComplete="off"
            maxLength={200}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <TextArea
            id="kiosk-job-notes"
            labelText="Notes (optional)"
            rows={4}
            maxLength={2000}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>
      )}

      {step === 'run' &&
        machine &&
        (run ? (
          <div className="kiosk-staff-item">
            <span className="kiosk-staff-item__text">
              <span className="kiosk-staff-item__title">Manual run</span>
              <span className="kiosk-staff-item__meta">{describeManualRun(run)}</span>
            </span>
            <Button kind="ghost" size="lg" onClick={() => setRun(null)}>
              Change
            </Button>
          </div>
        ) : (
          <ManualRunForm
            machineId={machine.id}
            firstBackLabel="Back"
            finishLabel="Next"
            onCancel={() => setStep('details')}
            onDone={(draft) => {
              setRun(draft);
              setStep('summary');
            }}
          />
        ))}

      {step === 'summary' && (
        <>
          {create.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="The job was not created"
              subtitle={kioskErrorText(create.error)}
            />
          )}
          <dl className="kiosk-staff-summary">
            <dt>Recipient</dt>
            <dd>{recipient?.displayName}</dd>
            <dt>Operator</dt>
            <dd>{operator?.displayName}</dd>
            <dt>Machine</dt>
            <dd>{machine ? `${machine.name} · ${machine.processName}` : '—'}</dd>
            <dt>Title</dt>
            <dd>{title.trim()}</dd>
            {notes.trim() && (
              <>
                <dt>Notes</dt>
                <dd>{notes.trim()}</dd>
              </>
            )}
            <dt>Run</dt>
            <dd>{run ? describeManualRun(run) : '—'}</dd>
          </dl>
        </>
      )}

      {!(step === 'run' && !run) && (
        <div className="kiosk-staff-wizard__nav">
          <Button
            kind="secondary"
            size="xl"
            renderIcon={ArrowLeft}
            disabled={index === 0 || create.isPending}
            onClick={back}
          >
            Back
          </Button>
          {step === 'summary' ? (
            <Button size="xl" renderIcon={Checkmark} disabled={create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? 'Creating…' : 'Create job'}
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
