import {
  Button,
  InlineLoading,
  InlineNotification,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@carbon/react';
import { Add, Edit, Run as RunIcon } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { TerminalStaffClaimableRun, TerminalStaffJob } from '../../../api/generated/models';
import { clockTime } from './format';
import { runStatus } from './status';
import { NewJobWizard } from './NewJobWizard';
import { kioskJobsQuery } from './queries';

/**
 * The jobs created or claimed on this tablet in the last twelve hours, newest first. New job sits in the table
 * header; every recorded run nobody has claimed (last 24 hours) has its own highlighted row with Claim. With neither
 * jobs nor runs the New job wizard opens directly.
 */
export function JobsList({
  onNewJob,
  onOpenJob,
  onClaim,
  onCreated,
}: {
  onNewJob: () => void;
  onOpenJob: (jobId: string) => void;
  onClaim: (run: TerminalStaffClaimableRun) => void;
  onCreated: (job: TerminalStaffJob) => void;
}) {
  const list = useQuery(kioskJobsQuery());
  if (list.isPending) return <InlineLoading description="Loading jobs…" />;
  if (list.isError)
    return (
      <InlineNotification
        kind="error"
        lowContrast
        hideCloseButton
        title="Jobs could not be loaded"
        subtitle="Go back to the staff menu and try again."
      />
    );
  const { jobs, claimableRuns } = list.data;
  // Nothing to list and nothing to claim: go straight into the New job wizard.
  if (jobs.length === 0 && claimableRuns.length === 0) return <NewJobWizard onCreated={onCreated} />;

  return (
    <div className="kiosk-staff-page">
      <h1 className="tablet-identify__title">Jobs</h1>
      <div className="kiosk-staff-table">
        <TableContainer>
          <Table size="xl" aria-label="Jobs created on this tablet">
            <TableHead>
              <TableRow>
                <TableHeader>Job</TableHeader>
                <TableHeader>Recipient</TableHeader>
                <TableHeader>Machine</TableHeader>
                <TableHeader>Runs</TableHeader>
                <TableHeader>Created</TableHeader>
                <TableHeader className="kiosk-staff-jobs__headaction">
                  <Button size="lg" renderIcon={Add} onClick={onNewJob}>
                    New job
                  </Button>
                </TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {claimableRuns.map((run) => (
                <TableRow key={run.id} className="kiosk-staff-jobs__claimable">
                  <TableCell>
                    <span className="kiosk-staff-jobs__title">{run.fileName ?? run.displayId}</span>
                    <span className="kiosk-staff-jobs__number">
                      Unassigned run · {runStatus(run.state, null).label}
                    </span>
                  </TableCell>
                  <TableCell>—</TableCell>
                  <TableCell>{run.machineName}</TableCell>
                  <TableCell>1</TableCell>
                  <TableCell>{clockTime(run.startedAt)}</TableCell>
                  <TableCell className="kiosk-staff-jobs__actioncell">
                    <Button kind="tertiary" size="md" renderIcon={RunIcon} onClick={() => onClaim(run)}>
                      Claim
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {jobs.map((job) => (
                <TableRow key={job.id} className="kiosk-staff-table__row" onClick={() => onOpenJob(job.id)}>
                  <TableCell>
                    <span className="kiosk-staff-jobs__title">{job.title ?? 'Untitled job'}</span>
                    <span className="kiosk-staff-jobs__number">{job.displayId}</span>
                  </TableCell>
                  <TableCell>{job.recipientName ?? '—'}</TableCell>
                  <TableCell>{job.machineName}</TableCell>
                  <TableCell>{job.runCount}</TableCell>
                  <TableCell>{clockTime(job.createdAt)}</TableCell>
                  <TableCell className="kiosk-staff-jobs__actioncell">
                    <Button
                      kind="tertiary"
                      size="md"
                      renderIcon={Edit}
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenJob(job.id);
                      }}
                    >
                      Edit
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </div>
      <p className="cds--form__helper-text">
        Jobs created on this tablet in the last 12 hours. Everything older is in the app.
      </p>
    </div>
  );
}
