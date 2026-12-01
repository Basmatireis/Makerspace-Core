import { useState } from 'react';
import type { TerminalStaffClaimableRun } from '../../../api/generated/models';
import { ClaimRunWizard } from './ClaimRunWizard';
import { JobDetail } from './JobDetail';
import { JobsList } from './JobsList';
import { NewJobWizard } from './NewJobWizard';
import { useLockOnRefusal } from './useLockOnRefusal';
import '../../machinelogbook/shared/shared.scss';
import '../../machinelogbook/styles/machines.scss';
import '../../machinelogbook/styles/jobs.scss';
import '../../machinelogbook/jobs/jobs.scss';
import './kioskStaffJobs.scss';

type View =
  | { kind: 'jobs' }
  | { kind: 'new' }
  | { kind: 'claim'; run: TerminalStaffClaimableRun }
  | { kind: 'job'; jobId: string };

/**
 * "Jobs & runs" of the kiosk's staff area: the jobs of this tablet, New job, claiming a recorded run and a job's page.
 * Loaded on demand from the staff area; a request the server refuses because the unlock ended locks the area.
 */
export default function KioskJobsArea({ onLocked }: { onLocked: () => void }) {
  const [view, setView] = useState<View>({ kind: 'jobs' });
  useLockOnRefusal(onLocked);

  const openJob = (jobId: string) => setView({ kind: 'job', jobId });
  switch (view.kind) {
    case 'new':
      return <NewJobWizard onCreated={(job) => openJob(job.id)} />;
    case 'claim':
      return (
        <ClaimRunWizard
          run={view.run}
          onCancel={() => setView({ kind: 'jobs' })}
          onClaimed={(job) => openJob(job.id)}
        />
      );
    case 'job':
      return <JobDetail jobId={view.jobId} onBack={() => setView({ kind: 'jobs' })} />;
    default:
      return (
        <JobsList
          onNewJob={() => setView({ kind: 'new' })}
          onOpenJob={openJob}
          onClaim={(run) => setView({ kind: 'claim', run })}
          onCreated={(job) => openJob(job.id)}
        />
      );
  }
}
