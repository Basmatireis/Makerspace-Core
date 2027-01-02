import { useQuery } from '@tanstack/react-query';
import type { PersonalOrder, PersonalRecentJob } from '../../api/generated/models';
import { LoadingSkeleton } from '../../app/LoadingSkeleton';
import { ErrorState } from '../../app/PageState';
import { useNow } from '../../app/useNow';
import { personalDashboardOptions } from '../dashboard/queries';
import '../dashboard/panel.scss';
import { RecentJobsPanel, RecentOrdersPanel } from './RecentPanels';
import { StatisticsSection, type Figures } from './StatisticsSection';
import './statistics.scss';

/** Everything the person did so far, with their latest jobs and orders. Only what the API returns to them is shown. */
export function StatisticsTab() {
  const dashboard = useQuery(personalDashboardOptions);
  if (dashboard.isPending) return <LoadingSkeleton kind="cards" label="Loading your statistics" />;
  if (dashboard.isError)
    return (
      <ErrorState
        title="Unable to load your statistics"
        message="Check the connection and try again."
        onRetry={() => void dashboard.refetch()}
      />
    );
  const { statistics, recentJobs, recentOrders } = dashboard.data;
  if (!statistics && !recentJobs && !recentOrders)
    return <p>There is nothing to count yet. Your open days, shifts and jobs show up here.</p>;
  return <StatisticsView figures={dashboard.data} />;
}

/** The figures of the signed-in person, or with `personId` those of somebody else. */
export function StatisticsView({
  figures: { statistics, recentJobs, recentOrders },
  personId,
}: {
  figures: { statistics?: Figures; recentJobs?: PersonalRecentJob[]; recentOrders?: PersonalOrder[] };
  personId?: string;
}) {
  const now = useNow();
  return (
    <div className="ps-page">
      {statistics && <StatisticsSection statistics={statistics} now={now} own={!personId} />}
      {(recentJobs || recentOrders) && (
        <div className="ps-recent">
          {recentJobs && <RecentJobsPanel jobs={recentJobs} personId={personId} />}
          {recentOrders && <RecentOrdersPanel orders={recentOrders} personId={personId} />}
        </div>
      )}
    </div>
  );
}
