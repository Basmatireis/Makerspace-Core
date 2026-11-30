import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiError, apiErrorCode } from '../../../api/http-client';
import type { TerminalStaffClaimableRun } from '../../../api/generated/models';
import { useLatestCallback } from '../../../app/useLatestCallback';
import { ClaimRunWizard } from './ClaimRunWizard';
import { JobDetail } from './JobDetail';
import { JobsList } from './JobsList';
import { NewJobWizard } from './NewJobWizard';
import { kioskStaffKeys } from './queries';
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

const isLocked = (error: unknown) =>
  error instanceof ApiError && error.status === 401 && apiErrorCode(error) === 'kiosk_staff_locked';

/**
 * "Jobs & runs" of the kiosk's staff area: the jobs of this tablet, New job, claiming a recorded run and a job's page.
 * Loaded on demand from the staff area; a request the server refuses because the unlock ended locks the area.
 */
export default function KioskJobsArea({ onLocked }: { onLocked: () => void }) {
  const [view, setView] = useState<View>({ kind: 'jobs' });
  const queryClient = useQueryClient();
  const locked = useLatestCallback(onLocked);
  // Subscribing to the caches is the one place that sees every refused request of this area.
  useEffect(() => {
    const ours = (key: readonly unknown[] | undefined) =>
      key?.[0] === kioskStaffKeys.all[0] && key[1] === kioskStaffKeys.all[1];
    const queries = queryClient.getQueryCache().subscribe((event) => {
      if (ours(event.query.queryKey) && isLocked(event.query.state.error)) locked();
    });
    const mutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.mutation && ours(event.mutation.options.mutationKey) && isLocked(event.mutation.state.error)) locked();
    });
    return () => {
      queries();
      mutations();
    };
  }, [queryClient, locked]);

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
