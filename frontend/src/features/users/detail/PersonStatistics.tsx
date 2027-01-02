import { useQuery } from '@tanstack/react-query';
import { LoadingSkeleton } from '../../../app/LoadingSkeleton';
import { ErrorState } from '../../../app/PageState';
import { StatisticsView } from '../../profile/StatisticsTab';
import { personStatisticsOptions } from '../queries';

/** The Statistics tab of the own profile, for somebody else. */
export function PersonStatistics({ personId }: { personId: string }) {
  const figures = useQuery(personStatisticsOptions(personId));
  if (figures.isPending) return <LoadingSkeleton kind="cards" label="Loading statistics" />;
  if (figures.isError)
    return (
      <ErrorState
        title="Unable to load the statistics"
        message="Check the connection and try again."
        onRetry={() => void figures.refetch()}
      />
    );
  const { recentJobs, recentOrders, ...statistics } = figures.data;
  return <StatisticsView figures={{ statistics, recentJobs, recentOrders }} personId={personId} />;
}
