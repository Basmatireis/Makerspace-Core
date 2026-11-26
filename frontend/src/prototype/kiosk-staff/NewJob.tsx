import {
  Button,
  ProgressIndicator,
  ProgressStep,
  RadioTile,
  SelectableTile,
  Tag,
  TextArea,
  TextInput,
  TileGroup,
} from '@carbon/react';
import { ArrowLeft, ArrowRight, Checkmark, Flash, Printer } from '@carbon/icons-react';
import { useState } from 'react';
import { initials } from '../../features/kiosk/components/format';
import { processes } from './mockData';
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
  runs: 'Add runs that are already done?',
  who: 'Who is creating this job?',
};

const statusTag = { finished: 'green', printing: 'blue', failed: 'red' } as const;

/**
 * New job as a touch wizard: one question per step, large tiles instead of dropdowns, and tapping a tile in a
 * single-choice step moves on by itself. Who creates the job is asked last, together with a summary.
 */
export function NewJob({ nav }: { nav: Nav }) {
  const { people, runs, createJob } = useProto();
  const [step, setStep] = useState<Step>('customer');
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [process, setProcess] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [runIds, setRunIds] = useState<string[]>([]);
  const [creatorId, setCreatorId] = useState<string | null>(null);

  const index = steps.indexOf(step);
  const customer = people.find((person) => person.id === customerId);
  const supervisors = people.filter((person) => person.role === 'Supervisor');
  // Only runs of the chosen machine can belong to this job.
  const machineRuns = runs.filter((run) => process?.endsWith(run.machine));

  const canGoOn: Record<Step, boolean> = {
    customer: Boolean(customerId),
    process: Boolean(process),
    details: title.trim().length > 0,
    runs: true,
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
        <TileGroup
          className="tablet-checkout"
          legend="Only people who are here"
          name="job-customer"
          valueSelected={customerId ?? undefined}
          onChange={(value) => {
            setCustomerId(String(value));
            next();
          }}
        >
          {people.map((person) => (
            <RadioTile key={person.id} id={`job-customer-${person.id}`} value={person.id}>
              <span className="tablet-person__row">
                <span className="tablet-person__avatar" aria-hidden="true">
                  {initials(person.name)}
                </span>
                <span className="tablet-person__name">{person.name}</span>
                <span className="tablet-person__since">{person.role}</span>
              </span>
            </RadioTile>
          ))}
        </TileGroup>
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

      {step === 'runs' &&
        (machineRuns.length === 0 ? (
          <p className="tablet-home__lead proto-wizard__empty">No unassigned runs on this machine. Just go on.</p>
        ) : (
          <div className="proto-runs">
            <p className="cds--form__helper-text">Optional. Unassigned runs on {process?.split(' · ')[1]}.</p>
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
          </div>
        ))}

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
            <dd>{runIds.length === 0 ? 'None' : `${runIds.length} added`}</dd>
          </dl>
          {supervisors.length === 0 ? (
            <p className="tablet-home__lead">No supervisor is checked in.</p>
          ) : (
            <TileGroup
              className="tablet-checkout"
              legend="Tap your name. Recorded as you, via Entrance tablet."
              name="job-creator"
              valueSelected={creatorId ?? undefined}
              onChange={(value) => setCreatorId(String(value))}
            >
              {supervisors.map((person) => (
                <RadioTile key={person.id} id={`job-creator-${person.id}`} value={person.id}>
                  <span className="tablet-person__row">
                    <span className="tablet-person__avatar" aria-hidden="true">
                      {initials(person.name)}
                    </span>
                    <span className="tablet-person__name">{person.name}</span>
                    <span className="tablet-person__since">since {person.since}</span>
                  </span>
                </RadioTile>
              ))}
            </TileGroup>
          )}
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
            {step === 'runs' && runIds.length === 0 ? 'Skip' : 'Next'}
          </Button>
        )}
      </div>
    </div>
  );
}
