import {
  Button,
  InlineLoading,
  InlineNotification,
  Modal,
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
} from '@carbon/react';
import { Add, ArrowLeft, Edit, TrashCan } from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  addTerminalStaffRun,
  deleteTerminalStaffRun,
  updateTerminalStaffRun,
} from '../../../api/generated/kiosk-staff/kiosk-staff';
import type { TerminalStaffJob, TerminalStaffRun } from '../../../api/generated/models';
import { StackCard } from '../../../app/components/CardList';
import { Fact, FactsGrid, FactTiles } from '../../../app/components/Facts';
import { formatQuantity } from '../../machinelogbook/shared/format';
import { EditJob } from './EditJob';
import { kioskErrorText } from './errors';
import { dateTime, runtime } from './format';
import { RunStatusTag } from './JobTags';
import { jobStatusTag, runStatus } from './status';
import { toRunInput, type ManualRunDraft } from './manualRun';
import { ManualRunForm } from './ManualRunForm';
import { kioskJobQuery, kioskStaffKeys } from './queries';

type Mode = { kind: 'view' } | { kind: 'edit' } | { kind: 'run'; run: TerminalStaffRun | null };

const outcomeText = {
  successful: 'Successful',
  partial_failure: 'Partial failure',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** The runs that make up the job; replaced manual runs are history and are not shown here. */
const activeRuns = (job: TerminalStaffJob) => job.runs.filter((run) => run.state !== 'replaced');

/**
 * A job created or claimed on this tablet, laid out like the app's job page: title with status tag, the fact tiles
 * (started, material, outcome, recipient, operator, machine), the runs table with Add, the material used, notes, and
 * the selected run's card with Edit and Remove for manual runs. Edit job changes title, notes, recipient and
 * operator. No prices, and no deleting the job.
 */
export function JobDetail({ jobId, onBack }: { jobId: string; onBack: () => void }) {
  const job = useQuery(kioskJobQuery(jobId));
  const [mode, setMode] = useState<Mode>({ kind: 'view' });
  if (job.isPending) return <InlineLoading description="Loading job…" />;
  if (job.isError)
    return (
      <div className="kiosk-staff-page">
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="The job could not be opened"
          subtitle={kioskErrorText(job.error)}
        />
        <Button kind="secondary" size="xl" renderIcon={ArrowLeft} onClick={onBack}>
          Jobs
        </Button>
      </div>
    );
  if (mode.kind === 'edit') return <EditJob job={job.data} onDone={() => setMode({ kind: 'view' })} />;
  if (mode.kind === 'run') return <RunEditor job={job.data} run={mode.run} onDone={() => setMode({ kind: 'view' })} />;
  return (
    <JobView
      job={job.data}
      onBack={onBack}
      onEdit={() => setMode({ kind: 'edit' })}
      onRun={(run) => setMode({ kind: 'run', run })}
    />
  );
}

/** Adds a run to the job or changes one of its manual runs, with the run steps of New job. */
function RunEditor({ job, run, onDone }: { job: TerminalStaffJob; run: TerminalStaffRun | null; onDone: () => void }) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationKey: kioskStaffKeys.all,
    mutationFn: (draft: ManualRunDraft) =>
      run
        ? updateTerminalStaffRun(job.id, run.id, { expectedVersion: run.version, run: toRunInput(draft) })
        : addTerminalStaffRun(job.id, { expectedJobVersion: job.version, run: toRunInput(draft) }),
    onSuccess: (updated) => {
      queryClient.setQueryData(kioskStaffKeys.job(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: kioskStaffKeys.jobs() });
      onDone();
    },
  });
  return (
    <div className="kiosk-staff-page kiosk-staff-wizard">
      {save.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="The run was not saved"
          subtitle={kioskErrorText(save.error)}
        />
      )}
      <ManualRunForm
        machineId={job.machine.id}
        initial={run ?? undefined}
        firstBackLabel="Cancel"
        finishLabel={run ? 'Save run' : 'Add run'}
        busy={save.isPending}
        onCancel={onDone}
        onDone={(draft) => save.mutate(draft)}
      />
    </div>
  );
}

function JobView({
  job,
  onBack,
  onEdit,
  onRun,
}: {
  job: TerminalStaffJob;
  onBack: () => void;
  onEdit: () => void;
  onRun: (run: TerminalStaffRun | null) => void;
}) {
  const queryClient = useQueryClient();
  const runs = activeRuns(job);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<TerminalStaffRun | null>(null);
  const selected = runs.find((run) => run.id === selectedId) ?? runs[0];
  const remove = useMutation({
    mutationKey: kioskStaffKeys.all,
    mutationFn: (run: TerminalStaffRun) => deleteTerminalStaffRun(job.id, run.id, { expectedVersion: run.version }),
    onSuccess: (updated) => {
      queryClient.setQueryData(kioskStaffKeys.job(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: kioskStaffKeys.jobs() });
      setRemoving(null);
      setSelectedId(null);
    },
  });
  const status = jobStatusTag[job.status];
  const running = job.status === 'running';
  const materials = [...new Set(runs.flatMap((run) => run.usages.map((usage) => usage.name)))];
  const usageLines = runs.flatMap((run) =>
    run.usages.map((usage, index) => ({ run, usage, key: `${run.id}-${index}` })),
  );

  return (
    <div className="kiosk-staff-page kiosk-staff-jobdetail">
      <div className="kiosk-staff-page__head">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={onBack}>
          Jobs
        </Button>
        <Button kind="secondary" size="lg" renderIcon={Edit} onClick={onEdit}>
          Edit job
        </Button>
      </div>
      <div className="kiosk-staff-jobdetail__title">
        <h1 className="tablet-identify__title">{job.title ?? 'Untitled job'}</h1>
        <span className="kiosk-staff-jobdetail__tags">
          <Tag type={status.type} size="md">
            {status.label}
          </Tag>
          <span className="kiosk-staff-jobs__number">{job.displayId}</span>
        </span>
      </div>

      <FactTiles
        label="Job facts"
        items={[
          {
            label: 'Started',
            value: job.startedAt ? dateTime(job.startedAt) : '—',
            helper: job.durationSeconds ? runtime(job.durationSeconds) : undefined,
          },
          { label: 'Material', value: materials.length ? materials.join(', ') : '—' },
          {
            label: 'Outcome',
            value: running ? 'Not yet' : job.outcome === 'unknown' ? '—' : outcomeText[job.outcome],
            helper: running ? 'until the runs end' : 'derived from the runs',
          },
          { label: 'Recipient', value: job.recipient?.displayName ?? '—' },
          { label: 'Operator', value: job.operator?.displayName ?? '—' },
          { label: 'Machine', value: job.machine.name, helper: job.machine.processName },
        ]}
      />

      <div className="mj-detail-layout">
        <div className="mj-stack">
          <TableContainer title="Runs" description="Every run of this job. Select a run to see it and change it.">
            <TableToolbar aria-label="Run actions">
              <TableToolbarContent>
                <Button size="lg" renderIcon={Add} onClick={() => onRun(null)}>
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
                {runs.map((run) => (
                  <TableRow
                    key={run.id}
                    isSelected={run.id === selected?.id}
                    className="mj-row-clickable"
                    onClick={() => setSelectedId(run.id)}
                  >
                    <TableCell>{run.displayId}</TableCell>
                    <TableCell>
                      <RunStatusTag state={run.state} outcome={run.outcome} />
                    </TableCell>
                    <TableCell>{dateTime(run.startedAt)}</TableCell>
                    <TableCell>{runtime(run.durationSeconds)}</TableCell>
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
                {usageLines.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4}>No material yet.</TableCell>
                  </TableRow>
                )}
                {usageLines.map(({ run, usage, key }) => (
                  <TableRow key={key}>
                    <TableCell>
                      {usage.ownership === 'external' ? `own: ${usage.name || usage.materialTypeName}` : usage.name}
                    </TableCell>
                    <TableCell>{run.displayId}</TableCell>
                    <TableCell>
                      {formatQuantity(usage.quantity)} {usage.unit}
                    </TableCell>
                    <TableCell>{usage.spoolDisplayId ?? '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>

          <StackCard
            title="Notes"
            action={
              <Button kind="ghost" size="sm" renderIcon={Edit} onClick={onEdit}>
                {job.notes ? 'Edit' : 'Add'}
              </Button>
            }
          >
            <p className="mj-notes">{job.notes ? job.notes : <span className="mj-secondary">No notes.</span>}</p>
          </StackCard>
        </div>

        <div className="mj-stack">
          {selected && (
            <SelectedRunCard
              run={selected}
              onlyRun={runs.length <= 1}
              onEdit={() => onRun(selected)}
              onRemove={() => setRemoving(selected)}
            />
          )}
        </div>
      </div>

      <Modal
        open={removing !== null}
        danger
        size="sm"
        modalHeading={`Remove run ${removing?.displayId ?? ''}?`}
        primaryButtonText={remove.isPending ? 'Removing…' : 'Remove run'}
        primaryButtonDisabled={remove.isPending}
        secondaryButtonText="Cancel"
        onRequestClose={() => {
          remove.reset();
          setRemoving(null);
        }}
        onRequestSubmit={() => removing && remove.mutate(removing)}
      >
        {remove.isError ? (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="The run was not removed"
            subtitle={kioskErrorText(remove.error)}
          />
        ) : (
          <p>The run is removed from the job and its material goes back to stock.</p>
        )}
      </Modal>
    </div>
  );
}

function SelectedRunCard({
  run,
  onlyRun,
  onEdit,
  onRemove,
}: {
  run: TerminalStaffRun;
  onlyRun: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const manual = run.source === 'manual';
  // The kiosk enters one material per run; a run with more is changed in the app.
  const editable = manual && run.usages.length <= 1;
  return (
    <StackCard
      title={`Run ${run.displayId}`}
      action={
        manual ? (
          <span className="kiosk-staff-jobdetail__runactions">
            <Button kind="ghost" size="sm" renderIcon={Edit} disabled={!editable} onClick={onEdit}>
              Edit
            </Button>
            <Button kind="danger--ghost" size="sm" renderIcon={TrashCan} disabled={onlyRun} onClick={onRemove}>
              Remove
            </Button>
          </span>
        ) : undefined
      }
    >
      <FactsGrid columns={2}>
        <Fact label="Status">{runStatus(run.state, run.outcome).label}</Fact>
        <Fact label="Kind">{manual ? 'Entered by hand' : 'Recorded by the machine'}</Fact>
        <Fact label="Start">{dateTime(run.startedAt)}</Fact>
        <Fact label="Runtime">{runtime(run.durationSeconds)}</Fact>
        <Fact label="Material">{run.usages.map((usage) => usage.name).join(', ') || '—'}</Fact>
        <Fact label="Spool">{run.usages.find((usage) => usage.spoolDisplayId)?.spoolDisplayId ?? '—'}</Fact>
        {run.fileName && <Fact label="File">{run.fileName}</Fact>}
      </FactsGrid>
      {manual && onlyRun && <p className="cds--form__helper-text">The only run of a job stays; change it instead.</p>}
      {manual && !editable && (
        <p className="cds--form__helper-text">This run has several materials; change it in the app.</p>
      )}
      {!manual && <p className="cds--form__helper-text">Runs recorded by the machine are changed in the app.</p>}
    </StackCard>
  );
}
