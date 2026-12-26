import { Button } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { WorkItem } from '../../../api/generated/models';
import { ActionRow, ActionRows } from '../../../app/components/ActionRows';
import { WarningNote } from '../../../app/components/WarningNote';
import { StackCard } from '../../../app/components/CardList';
import { formatDate } from '../../../app/dateTime';
import { workItemsQuery } from '../../machinelogbook/queries';
import { machineLogbookPaths } from '../../machinelogbook/shared/paths';
import { workItemName } from '../../machinelogbook/shared/status';
import { formatMoney } from '../../orders/formatting';

const statusLabels: Record<WorkItem['status'], string> = {
  planned: 'Planned',
  running: 'Running',
  running_unassigned: 'Running',
  unassigned: 'Unassigned',
  needs_outcome: 'Finished',
  successful: 'Finished',
  partial_failure: 'Partly failed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** The latest machine jobs for the person. Render only for people with `machine_jobs.read`. */
export function LatestJobsCard({ personId }: { personId: string }) {
  const jobs = useQuery(workItemsQuery({ customerId: personId, page: 1, pageSize: 5 }));
  if (!jobs.data || jobs.data.items.length === 0) return null;
  return (
    <StackCard
      title="Latest jobs"
      action={
        <Button as={Link} to={machineLogbookPaths.jobs({ customer: personId })} kind="ghost" size="md">
          All jobs
        </Button>
      }
    >
      <ActionRows>
        {jobs.data.items.map((job) => (
          <ActionRow
            key={job.id}
            title={
              <Link className="cds--link" to={machineLogbookPaths.job(job.id)}>
                {workItemName(job)}
              </Link>
            }
            text={`${job.machineName}, ${formatDate(job.startedAt)}`}
          >
            {job.billing?.state === 'not_on_order' ? (
              <WarningNote>
                {job.effectivePrice ? `${formatMoney(job.effectivePrice)} not billed` : 'Not billed'}
              </WarningNote>
            ) : (
              statusLabels[job.status]
            )}
          </ActionRow>
        ))}
      </ActionRows>
    </StackCard>
  );
}
