import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableToolbar,
  TableToolbarContent,
  Tag,
  TextArea,
  TextInput,
} from '@carbon/react';
import { Add, ArrowLeft, Checkmark, Edit, TrashCan } from '@carbon/icons-react';
import { useState } from 'react';
import { StackCard } from '../../app/components/CardList';
import { Fact, FactsGrid, FactTiles } from '../../app/components/Facts';
import type { KioskJob } from './kioskJobs';
import { ManualRunForm } from './ManualRunForm';
import { materialName, outcomeLabels, type ManualRun } from './manualRun';
import type { Run } from './mockData';
import { PersonTable } from './PersonTable';
import { useProto } from './protoState';
import type { Nav } from './screens';

type Mode =
  | { kind: 'view' }
  | { kind: 'edit' }
  | { kind: 'person'; role: 'recipient' | 'operator' }
  | { kind: 'run'; runId: string | null };

/** One line of the runs table: a run entered here or a recorded run that was claimed. */
interface RunLine {
  id: string;
  label: string;
  manual: ManualRun | null;
  recorded: Run | null;
  status: 'running' | 'succeeded' | 'failed' | 'finished';
  start: string;
  runtime: string;
}

const dateTime = (date: Date) =>
  date.toLocaleString([], { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const runtime = (minutes: number) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;

const statusTag: Record<RunLine['status'], { label: string; type: 'blue' | 'green' | 'red' | 'teal' }> = {
  running: { label: 'Running', type: 'blue' },
  succeeded: { label: 'Successful', type: 'green' },
  failed: { label: 'Failed', type: 'red' },
  finished: { label: 'Finished', type: 'teal' },
};

function runLines(job: KioskJob): RunLine[] {
  const manual = job.runs.map((run, index) => ({
    id: run.id,
    label: `${job.number}-${index + 1}`,
    manual: run,
    recorded: null,
    status:
      run.outcome ?? (run.startsAt.getTime() + run.minutes * 60_000 > Date.now() ? 'running' : ('finished' as const)),
    start: dateTime(run.startsAt),
    runtime: runtime(run.minutes),
  }));
  const recorded = job.recordedRuns.map((run, index) => ({
    id: run.id,
    label: `${job.number}-${job.runs.length + index + 1}`,
    manual: null,
    recorded: run,
    status: run.status === 'printing' ? 'running' : run.status === 'failed' ? 'failed' : ('succeeded' as const),
    start: run.started,
    runtime: run.duration,
  }));
  return [...manual, ...recorded] as RunLine[];
}

/**
 * A job created or claimed on this tablet, laid out like the app's job page: title with status tags, the fact tiles
 * (started, material, outcome, recipient, operator, machine), the runs table with Add, the material used, notes, and
 * the selected run's card with its actions. Edit job changes title, notes, recipient and operator. No prices here.
 */
export function JobDetail({ nav, jobId }: { nav: Nav; jobId: string }) {
  const { kioskJobs, updateKioskJob } = useProto();
  const [mode, setMode] = useState<Mode>({ kind: 'view' });
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
            setSelectedId(run.id);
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
            setMode({ kind: 'edit' });
          }}
        />
        <div className="proto-wizard__nav">
          <Button kind="secondary" size="xl" renderIcon={ArrowLeft} onClick={() => setMode({ kind: 'edit' })}>
            Back
          </Button>
        </div>
      </div>
    );
  }

  if (mode.kind === 'edit') {
    return (
      <div className="proto-page proto-wizard">
        <h1 className="tablet-identify__title">Edit job</h1>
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
            rows={3}
            value={job.notes}
            onChange={(event) => updateKioskJob(job.id, { notes: event.target.value })}
          />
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
          </dl>
        </div>
        <div className="proto-wizard__nav">
          <span />
          <Button size="xl" renderIcon={Checkmark} onClick={() => setMode({ kind: 'view' })}>
            Done
          </Button>
        </div>
      </div>
    );
  }

  const lines = runLines(job);
  const selected = lines.find((line) => line.id === selectedId) ?? lines[0];
  const running = lines.some((line) => line.status === 'running');
  const outcomes = lines.filter((line) => line.status !== 'running').map((line) => line.status);
  const outcome =
    lines.length === 0 || running
      ? null
      : outcomes.every((value) => value === 'failed')
        ? 'failed'
        : outcomes.some((value) => value === 'failed')
          ? 'partial'
          : 'succeeded';
  const totalMinutes = job.runs.reduce((sum, run) => sum + run.minutes, 0);
  const firstStart = job.runs.map((run) => run.startsAt).sort((a, b) => a.getTime() - b.getTime())[0];
  const materials = [...new Set(job.runs.map((run) => materialName(run.material)))];

  return (
    <div className="proto-page proto-jobdetail">
      <div className="proto-page__head">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={() => nav.go({ kind: 'jobs' })}>
          Jobs
        </Button>
        <Button kind="secondary" size="lg" renderIcon={Edit} onClick={() => setMode({ kind: 'edit' })}>
          Edit job
        </Button>
      </div>
      <div className="proto-jobdetail__title">
        <h1 className="tablet-identify__title">{job.title || 'Untitled job'}</h1>
        <span className="proto-jobdetail__tags">
          <Tag type={running ? 'blue' : lines.length ? 'teal' : 'gray'} size="md">
            {running ? 'Running' : lines.length ? 'Finished' : 'Planned'}
          </Tag>
          {outcome === 'succeeded' && (
            <Tag type="green" size="md">
              Successful
            </Tag>
          )}
          {outcome === 'partial' && (
            <Tag type="warm-gray" size="md">
              Partial failure
            </Tag>
          )}
          {outcome === 'failed' && (
            <Tag type="red" size="md">
              Failed
            </Tag>
          )}
          <span className="proto-jobs__number">{job.number}</span>
        </span>
      </div>

      <FactTiles
        label="Job facts"
        items={[
          {
            label: 'Started',
            value: firstStart ? dateTime(firstStart) : (lines[0]?.start ?? '—'),
            helper: totalMinutes ? runtime(totalMinutes) : lines[0]?.runtime,
          },
          { label: 'Material', value: materials.length ? materials.join(', ') : '—' },
          {
            label: 'Outcome',
            value: running
              ? 'Not yet'
              : outcome
                ? { succeeded: 'Successful', partial: 'Partial failure', failed: 'Failed' }[outcome]
                : '—',
            helper: running ? 'until the runs end' : 'derived from the runs',
          },
          { label: 'Recipient', value: job.recipient.name },
          { label: 'Operator', value: job.operator.name },
          { label: 'Machine', value: job.process.split(' · ')[1], helper: job.process.split(' · ')[0] },
        ]}
      />

      <div className="mj-detail-layout">
        <div className="mj-stack">
          <TableContainer title="Runs" description="Every run of this job. Select a run to see it and change it.">
            <TableToolbar aria-label="Run actions">
              <TableToolbarContent>
                <Button size="lg" renderIcon={Add} onClick={() => setMode({ kind: 'run', runId: null })}>
                  Add
                </Button>
              </TableToolbarContent>
            </TableToolbar>
            <Table size="lg" aria-label="Runs">
              <TableHead>
                <TableRow>
                  <TableHeader>Run</TableHeader>
                  <TableHeader>Status</TableHeader>
                  <TableHeader>Start</TableHeader>
                  <TableHeader>Runtime</TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4}>No run yet.</TableCell>
                  </TableRow>
                )}
                {lines.map((line) => (
                  <TableRow
                    key={line.id}
                    isSelected={line.id === selected?.id}
                    className="mj-row-clickable"
                    onClick={() => setSelectedId(line.id)}
                  >
                    <TableCell>{line.label}</TableCell>
                    <TableCell>
                      <Tag type={statusTag[line.status].type} size="sm">
                        {statusTag[line.status].label}
                      </Tag>
                    </TableCell>
                    <TableCell>{line.start}</TableCell>
                    <TableCell>{line.runtime}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>

          <TableContainer title="Material" description="Everything the runs of this job used.">
            <Table size="lg" aria-label="Material">
              <TableHead>
                <TableRow>
                  <TableHeader>Material</TableHeader>
                  <TableHeader>Run</TableHeader>
                  <TableHeader>Amount</TableHeader>
                  <TableHeader>Spool</TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {job.runs.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4}>No material yet.</TableCell>
                  </TableRow>
                )}
                {lines
                  .filter((line) => line.manual)
                  .map((line) => {
                    const run = line.manual!;
                    const hex = run.material.kind === 'stock' ? run.material.item.hex : undefined;
                    const unit = run.material.kind === 'stock' ? run.material.item.unit : 'g';
                    return (
                      <TableRow key={line.id}>
                        <TableCell>
                          <span className="mj-inline">
                            {hex && <span className="mj-swatch" style={{ backgroundColor: hex }} aria-hidden="true" />}
                            <span>{materialName(run.material)}</span>
                          </span>
                        </TableCell>
                        <TableCell>{line.label}</TableCell>
                        <TableCell>
                          {String(run.quantity).replace('.', ',')} {unit}
                        </TableCell>
                        <TableCell>{run.spoolId ?? '—'}</TableCell>
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          </TableContainer>

          <StackCard
            title="Notes"
            action={
              <Button kind="ghost" size="sm" renderIcon={Edit} onClick={() => setMode({ kind: 'edit' })}>
                {job.notes ? 'Edit' : 'Add'}
              </Button>
            }
          >
            <p className="mj-notes">{job.notes ? job.notes : <span className="mj-secondary">No notes.</span>}</p>
          </StackCard>
        </div>

        <div className="mj-stack">
          {selected && (
            <StackCard
              title={`Run ${selected.label}`}
              action={
                selected.manual ? (
                  <span className="proto-jobdetail__runactions">
                    <Button
                      kind="ghost"
                      size="sm"
                      renderIcon={Edit}
                      onClick={() => setMode({ kind: 'run', runId: selected.id })}
                    >
                      Edit
                    </Button>
                    <Button
                      kind="danger--ghost"
                      size="sm"
                      renderIcon={TrashCan}
                      onClick={() => {
                        updateKioskJob(job.id, { runs: job.runs.filter((item) => item.id !== selected.id) });
                        setSelectedId(null);
                      }}
                    >
                      Remove
                    </Button>
                  </span>
                ) : undefined
              }
            >
              <FactsGrid columns={2}>
                <Fact label="Status">{statusTag[selected.status].label}</Fact>
                <Fact label="Kind">{selected.manual ? 'Entered by hand' : 'Recorded by the machine'}</Fact>
                <Fact label="Start">{selected.start}</Fact>
                <Fact label="Runtime">{selected.runtime}</Fact>
                {selected.manual && (
                  <>
                    <Fact label="Material">{materialName(selected.manual.material)}</Fact>
                    <Fact label="Spool">{selected.manual.spoolId ?? '—'}</Fact>
                    <Fact label="Outcome">
                      {selected.manual.outcome ? outcomeLabels[selected.manual.outcome] : 'Not yet'}
                    </Fact>
                  </>
                )}
                {selected.recorded && <Fact label="File">{selected.recorded.file}</Fact>}
              </FactsGrid>
            </StackCard>
          )}
        </div>
      </div>
    </div>
  );
}
