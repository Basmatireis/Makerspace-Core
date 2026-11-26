import { Button, IconButton, TextArea, TextInput } from '@carbon/react';
import { Add, ArrowLeft, Edit, TrashCan } from '@carbon/icons-react';
import { useState } from 'react';
import { ManualRunForm } from './ManualRunForm';
import { describeManualRun } from './manualRun';
import { PersonTable } from './PersonTable';
import { useProto } from './protoState';
import type { Nav } from './screens';

type Mode =
  { kind: 'view' } | { kind: 'person'; role: 'recipient' | 'operator' } | { kind: 'run'; runId: string | null };

/**
 * One job created on this tablet: title and notes change in place, recipient and operator through the person
 * table, runs are added, changed (the run steps, filled in) or removed. Everything is saved right away.
 */
export function JobDetail({ nav, jobId }: { nav: Nav; jobId: string }) {
  const { kioskJobs, updateKioskJob } = useProto();
  const [mode, setMode] = useState<Mode>({ kind: 'view' });
  const job = kioskJobs.find((item) => item.id === jobId);
  if (!job) return null;

  if (mode.kind === 'run') {
    const editing = job.runs.find((run) => run.id === mode.runId);
    return (
      <div className="proto-page proto-wizard">
        <ManualRunForm
          process={job.process.split(' · ')[0]}
          initial={editing}
          firstBackLabel="Cancel"
          finishLabel={editing ? 'Save run' : 'Add run'}
          onCancel={() => setMode({ kind: 'view' })}
          onAdd={(run) => {
            updateKioskJob(job.id, {
              runs: editing ? job.runs.map((item) => (item.id === run.id ? run : item)) : [...job.runs, run],
            });
            setMode({ kind: 'view' });
          }}
        />
      </div>
    );
  }

  if (mode.kind === 'person') {
    const current = job[mode.role];
    return (
      <div className="proto-page proto-wizard">
        <h1 className="tablet-identify__title">{mode.role === 'recipient' ? 'Who is it for?' : 'Who runs it?'}</h1>
        <PersonTable
          id={`job-edit-${mode.role}`}
          title={mode.role === 'recipient' ? 'Recipient' : 'Operator'}
          presentFirst
          selectedId={current.id}
          onSelect={(id, name) => {
            updateKioskJob(job.id, { [mode.role]: { id, name } });
            setMode({ kind: 'view' });
          }}
        />
        <div className="proto-wizard__nav">
          <Button kind="secondary" size="xl" renderIcon={ArrowLeft} onClick={() => setMode({ kind: 'view' })}>
            Back
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="proto-page proto-jobdetail">
      <div className="proto-page__head">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={() => nav.go({ kind: 'jobs' })}>
          Jobs
        </Button>
        <span className="proto-jobs__number">
          {job.number} · created {job.createdAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>
      <h1 className="tablet-identify__title">{job.title || 'Untitled job'}</h1>

      <dl className="proto-wizard__summary proto-jobdetail__people">
        <dt>Recipient</dt>
        <dd>
          {job.recipient.name}
          <Button kind="ghost" size="md" onClick={() => setMode({ kind: 'person', role: 'recipient' })}>
            Change
          </Button>
        </dd>
        <dt>Operator</dt>
        <dd>
          {job.operator.name}
          <Button kind="ghost" size="md" onClick={() => setMode({ kind: 'person', role: 'operator' })}>
            Change
          </Button>
        </dd>
        <dt>Machine</dt>
        <dd>{job.process}</dd>
      </dl>

      <div className="proto-form proto-form--wide">
        <TextInput
          id="job-edit-title"
          size="lg"
          labelText="Title"
          value={job.title}
          onChange={(event) => updateKioskJob(job.id, { title: event.target.value })}
        />
        <TextArea
          id="job-edit-notes"
          labelText="Notes (optional)"
          rows={2}
          value={job.notes}
          onChange={(event) => updateKioskJob(job.id, { notes: event.target.value })}
        />
      </div>

      <div className="proto-jobdetail__runs">
        <div className="proto-page__head">
          <h2 className="proto-persontable__title">Runs</h2>
          <Button kind="tertiary" size="lg" renderIcon={Add} onClick={() => setMode({ kind: 'run', runId: null })}>
            Add run
          </Button>
        </div>
        {job.runs.length + job.recordedRuns.length === 0 && <p className="tablet-home__lead">No run yet.</p>}
        {job.recordedRuns.map((run) => (
          <div key={run.id} className="proto-manualrun__item">
            <span className="proto-run__text">
              <span className="proto-run__file">{run.file}</span>
              <span className="proto-run__meta">
                Recorded on {run.machine} · started {run.started} · {run.duration} · {run.status}
              </span>
            </span>
          </div>
        ))}
        {job.runs.map((run) => (
          <div key={run.id} className="proto-manualrun__item">
            <span className="proto-run__text">
              <span className="proto-run__file">Manual run</span>
              <span className="proto-run__meta">{describeManualRun(run)}</span>
            </span>
            <span className="proto-jobdetail__runactions">
              <IconButton
                kind="ghost"
                size="lg"
                label="Edit run"
                onClick={() => setMode({ kind: 'run', runId: run.id })}
              >
                <Edit />
              </IconButton>
              <IconButton
                kind="ghost"
                size="lg"
                label="Remove run"
                onClick={() => updateKioskJob(job.id, { runs: job.runs.filter((item) => item.id !== run.id) })}
              >
                <TrashCan />
              </IconButton>
            </span>
          </div>
        ))}
      </div>
      <p className="cds--form__helper-text">Changes are saved right away.</p>
    </div>
  );
}
