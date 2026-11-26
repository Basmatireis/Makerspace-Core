import {
  Button,
  IconButton,
  ProgressIndicator,
  ProgressStep,
  RadioTile,
  SelectableTile,
  Tag,
  TextArea,
  TextInput,
  TileGroup,
} from '@carbon/react';
import { Add, ArrowLeft, ArrowRight, Checkmark, Flash, Printer, TrashCan } from '@carbon/icons-react';
import { useState } from 'react';
import { processes } from './mockData';
import { PersonTable } from './PersonTable';
import { ManualRunForm } from './ManualRunForm';
import { describeManualRun, type ManualRun } from './manualRun';
import { useProto } from './protoState';
import { BackToMenu } from './StaffMenu';
import type { Nav } from './screens';

const steps = ['customer', 'process', 'details', 'runs', 'who'] as const;
type Step = (typeof steps)[number];

const stepLabels: Record<Step, string> = {
  customer: 'Customer',
  process: 'Machine',
  details: 'Details',
  runs: 'Runs',
  who: 'Confirm',
};

const stepTitles: Record<Step, string> = {
  customer: 'Who is the job for?',
  process: 'Which machine?',
  details: 'What is it?',
  runs: 'What ran on the machine?',
  who: 'Who is creating this job?',
};

const statusTag = { finished: 'green', printing: 'blue', failed: 'red' } as const;

/**
 * New job as a touch wizard: one question per step, large tiles instead of dropdowns, and tapping a tile in a
 * single-choice step moves on by itself. Who creates the job is asked last, together with a summary.
 */
export function NewJob({ nav }: { nav: Nav }) {
  const { runs, createJob } = useProto();
  const [step, setStep] = useState<Step>('customer');
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [process, setProcess] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [runIds, setRunIds] = useState<string[]>([]);
  const [manualRuns, setManualRuns] = useState<ManualRun[]>([]);
  const [addingManual, setAddingManual] = useState(false);
  const runCount = runIds.length + manualRuns.length;
  const [creatorId, setCreatorId] = useState<string | null>(null);

  const index = steps.indexOf(step);
  // Only runs of the chosen machine can belong to this job.
  const machineRuns = runs.filter((run) => process?.endsWith(run.machine));

  const canGoOn: Record<Step, boolean> = {
    customer: Boolean(customer),
    process: Boolean(process),
    details: title.trim().length > 0,
    // A job without any run has nothing to bill, so at least one run is needed.
    runs: runCount > 0 && !addingManual,
    who: Boolean(creatorId),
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
    if (!customer) return;
    createJob(runIds);
    nav.go({
      kind: 'done',
      title: 'Job created',
      text: `Job created for ${customer.name}. Jobs are not listed on this tablet.`,
      primary: { label: 'New job', screen: { kind: 'new-job' } },
      secondary: { label: 'Back to staff menu', screen: { kind: 'staff-menu' } },
    });
  }

  return (
    <div className="proto-page proto-wizard">
      <BackToMenu nav={nav} />
      <ProgressIndicator currentIndex={index} spaceEqually aria-label="New job progress">
        {steps.map((key) => (
          <ProgressStep key={key} label={stepLabels[key]} />
        ))}
      </ProgressIndicator>

      <h1 className="tablet-identify__title">{stepTitles[step]}</h1>

      {step === 'customer' && (
        <PersonTable
          id="job-customer"
          title="Customer"
          presentFirst
          selectedId={customer?.id ?? null}
          onSelect={(id, name) => setCustomer({ id, name })}
        />
      )}

      {step === 'process' && (
        <TileGroup
          className="proto-wizard__choices"
          legend="Process and machine"
          name="job-process"
          valueSelected={process ?? undefined}
          onChange={(value) => {
            setProcess(String(value));
            setRunIds([]);
            next();
          }}
        >
          {processes.map((item) => {
            const [kind, machine] = item.split(' · ');
            const Icon = kind?.startsWith('Laser') ? Flash : Printer;
            return (
              <RadioTile key={item} id={`job-process-${item}`} value={item}>
                <span className="proto-wizard__choice">
                  <Icon size={32} aria-hidden="true" />
                  <span className="proto-menu__title">{machine}</span>
                  <span className="proto-menu__text">{kind}</span>
                </span>
              </RadioTile>
            );
          })}
        </TileGroup>
      )}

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

      {step === 'runs' && (
        <div className="proto-runs">
          {manualRuns.map((run) => (
            <div key={run.id} className="proto-manualrun__item">
              <span className="proto-run__text">
                <span className="proto-run__file">Manual run</span>
                <span className="proto-run__meta">{describeManualRun(run)}</span>
              </span>
              <IconButton
                kind="ghost"
                size="lg"
                label="Remove run"
                onClick={() => setManualRuns((current) => current.filter((item) => item.id !== run.id))}
              >
                <TrashCan />
              </IconButton>
            </div>
          ))}

          {addingManual ? (
            <ManualRunForm
              onCancel={() => setAddingManual(false)}
              onAdd={(run) => {
                setManualRuns((current) => [...current, run]);
                setAddingManual(false);
              }}
            />
          ) : (
            <Button kind="tertiary" size="xl" renderIcon={Add} onClick={() => setAddingManual(true)}>
              Add a manual run
            </Button>
          )}

          {machineRuns.length > 0 && (
            <>
              <p className="cds--form__helper-text">
                Or add runs {process?.split(' · ')[1]} recorded that nobody has claimed yet:
              </p>
              {machineRuns.map((run) => (
                <SelectableTile
                  key={run.id}
                  id={`job-run-${run.id}`}
                  className="proto-run"
                  selected={runIds.includes(run.id)}
                  onChange={(_event, value) =>
                    setRunIds((current) => (value ? [...current, run.id] : current.filter((id) => id !== run.id)))
                  }
                >
                  <span className="proto-run__row">
                    <span className="proto-thumb" aria-hidden="true" />
                    <span className="proto-run__text">
                      <span className="proto-run__file">{run.file}</span>
                      <span className="proto-run__meta">
                        started {run.started} · {run.duration}
                      </span>
                    </span>
                    <Tag type={statusTag[run.status]} size="md">
                      {run.status}
                    </Tag>
                  </span>
                </SelectableTile>
              ))}
            </>
          )}
        </div>
      )}

      {step === 'who' && (
        <>
          <dl className="proto-wizard__summary">
            <dt>Customer</dt>
            <dd>{customer?.name}</dd>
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
            <dt>Runs</dt>
            <dd>
              {[
                manualRuns.length > 0 && `${manualRuns.length} manual`,
                runIds.length > 0 && `${runIds.length} recorded`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </dd>
          </dl>
          <PersonTable id="job-creator" title="Created by" selectedId={creatorId} onSelect={(id) => setCreatorId(id)} />
          <p className="cds--form__helper-text">Recorded as this person, via Entrance tablet.</p>
        </>
      )}

      <div className="proto-wizard__nav">
        <Button kind="secondary" size="xl" renderIcon={ArrowLeft} disabled={index === 0} onClick={back}>
          Back
        </Button>
        {step === 'who' ? (
          <Button size="xl" renderIcon={Checkmark} disabled={!canGoOn.who} onClick={create}>
            Create job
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
