import { useState } from 'react';
import { InlineLoading, SkeletonPlaceholder, Tab, TabList, TabPanel, TabPanels, Tabs } from '@carbon/react';
import { useSearchParams } from 'react-router-dom';
import { PageShell } from '../../app/PageShell';
import { ErrorState } from '../../app/PageState';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import type { Go } from './Board';
import { Controls, FilterChips } from './parts';
import { pictureOfId } from './report/model';
import { Report } from './report/Report';
import { StatsContext, useStatistics } from './store';
import { Jobs } from './tabs/Jobs';
import { Machines } from './tabs/Machines';
import { Material } from './tabs/Material';
import { Money } from './tabs/Money';
import { Visitors } from './tabs/Visitors';
import './statistics.scss';

const TABS = [
  { id: 'visitors', label: 'Visitors', Content: Visitors },
  { id: 'machines', label: 'Machines', Content: Machines },
  { id: 'jobs', label: 'Jobs', Content: Jobs },
  { id: 'money', label: 'Money', Content: Money },
  { id: 'material', label: 'Material', Content: Material },
  { id: 'report', label: 'Report', Content: Report },
];

/** The figures, the picture and the panel, before their numbers are there. */
function BoardSkeleton() {
  return (
    <div className="st-board" role="status" aria-label="Loading statistics">
      <SkeletonPlaceholder className="st-skeleton st-skeleton--figures" />
      <div className="st-board__main">
        <SkeletonPlaceholder className="st-skeleton" />
        <SkeletonPlaceholder className="st-skeleton" />
      </div>
    </div>
  );
}

export function StatisticsPage() {
  const [params, setParams] = useSearchParams();
  const { query, state } = useStatistics();
  const seesVisitors = hasPermission(useCurrentUser(), PermissionId.attendancestatisticsread);
  // What another page or a finding asked to have selected; it only counts for the figure it was sent with.
  const [target, setTarget] = useState<{ tab?: string; figure?: string; pick?: string; count: number }>({ count: 0 });
  const tabs = TABS.filter(({ id }) => id !== 'visitors' || seesVisitors);
  const tab = tabs.find(({ id }) => id === params.get('tab'))?.id ?? tabs[0].id;
  const figure = pictureOfId(`${tab}/${params.get('figure')}`) ? (params.get('figure') ?? undefined) : undefined;
  const pick = target.tab === tab && target.figure === figure ? target.pick : undefined;
  const go: Go = (next, figure, pick) => {
    setTarget({ tab: next, figure, pick, count: target.count + 1 });
    setParams((old) => {
      const changed = new URLSearchParams(old);
      changed.set('tab', next);
      if (figure) changed.set('figure', figure);
      else changed.delete('figure');
      return changed;
    });
    window.scrollTo(0, 0);
  };
  return (
    <StatsContext.Provider value={state}>
      <Tabs
        selectedIndex={tabs.findIndex(({ id }) => id === tab)}
        onChange={({ selectedIndex }) => go(tabs[selectedIndex].id)}
      >
        <PageShell
          title="Statistics"
          width="wide"
          className="st-page"
          actions={
            state && (
              <>
                {query.isPlaceholderData && <InlineLoading className="st-loading" description="Loading" />}
                <Controls />
              </>
            )
          }
          tabs={
            <TabList aria-label="Statistics">
              {tabs.map(({ id, label }) => (
                <Tab key={id}>{label}</Tab>
              ))}
            </TabList>
          }
        >
          {state && <FilterChips />}
          {state && query.isError && (
            <ErrorState message="The statistics could not be loaded." onRetry={() => void query.refetch()} />
          )}
          <TabPanels>
            {tabs.map(({ id, Content }) => (
              <TabPanel key={id} className="st-tab">
                {id !== tab ? null : state ? (
                  <Content key={target.count} figure={figure} pick={pick} go={go} />
                ) : query.isError ? (
                  <ErrorState message="The statistics could not be loaded." onRetry={() => void query.refetch()} />
                ) : (
                  <BoardSkeleton />
                )}
              </TabPanel>
            ))}
          </TabPanels>
        </PageShell>
      </Tabs>
    </StatsContext.Provider>
  );
}
