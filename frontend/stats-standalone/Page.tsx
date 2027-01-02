import { useState } from 'react';
import { Tab, TabList, TabPanel, TabPanels, Tabs, Tag } from '@carbon/react';
import { useSearchParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import type { Go } from './Board';
import { Controls, FilterChips, JobsDialog } from './parts';
import { Overview } from './Overview';
import { Visits } from './Visits';
import { Machines } from './Machines';
import { Money } from './Money';
import { Explore } from './Explore';
import { Report } from './Report';

const TABS = [['overview', 'Overview'], ['visits', 'Visits'], ['machines', 'Machines'], ['money', 'Money & material'], ['explore', 'Explore'], ['report', 'Report']] as const;
const PAGES = { overview: Overview, visits: Visits, machines: Machines, money: Money, explore: Explore, report: Report };
export function StatisticsPage() {
  const [params, setParams] = useSearchParams();
  const [target, setTarget] = useState<{ figure?: string; pick?: string; at: number }>({ at: 0 });
  const tab = params.get('tab') ?? 'overview';
  const go: Go = (next, figure, pick) => { setTarget({ figure, pick, at: target.at + 1 }); setParams(next === 'overview' ? {} : { tab: next }); window.scrollTo(0, 0); };
  return (
    <Tabs selectedIndex={Math.max(0, TABS.findIndex(([id]) => id === tab))} onChange={({ selectedIndex }) => go(TABS[selectedIndex][0])}>
      <PageShell title="Statistics" titleAdornment={<Tag size="sm" type="blue">Sample data</Tag>} width="wide" className="st-page" actions={<Controls />}
        tabs={<TabList aria-label="Statistics">{TABS.map(([id, label]) => <Tab key={id}>{label}</Tab>)}</TabList>}>
        <FilterChips />
        <TabPanels>{TABS.map(([id]) => { const Content = PAGES[id]; return <TabPanel key={id} className="st-tab">{id === tab && <Content key={target.at} figure={target.figure} pick={target.pick} go={go} />}</TabPanel>; })}</TabPanels>
        <JobsDialog />
      </PageShell>
    </Tabs>
  );
}
