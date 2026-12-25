import { useState } from 'react';
import { Button, Tab, TabList, TabPanel, TabPanels, Tabs } from '@carbon/react';
import { Report as ReportIcon } from '@carbon/icons-react';
import { useSearchParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { Controls, JobsDialog } from './parts';
import { Overview } from './Overview';
import { Visits } from './Visits';
import { Machines } from './Machines';
import { Money } from './Money';
import { Explore } from './Explore';
import { Report } from './Report';

const TABS = [['overview', 'Overview'], ['visits', 'Visits'], ['machines', 'Machines'], ['money', 'Money & material'], ['explore', 'Explore']] as const;
export function StatisticsPage() {
  const [params, setParams] = useSearchParams();
  const [pick, setPick] = useState<string>();
  const tab = params.get('tab') ?? 'overview';
  const go = (next: string, chosen?: string) => { setPick(chosen); setParams(next === 'overview' ? {} : { tab: next }); window.scrollTo(0, 0); };
  if (tab === 'report') return (
    <PageShell title="Report" width="wide" breadcrumbs={[{ label: 'Administration' }, { label: 'Statistics', to: '/statistics' }]}>
      <Controls /><Report />
    </PageShell>
  );
  const page = { overview: <Overview go={go} />, visits: <Visits key={pick} pick={pick} />, machines: <Machines key={pick} pick={pick} />, money: <Money key={pick} pick={pick} />, explore: <Explore /> };
  return (
    <Tabs selectedIndex={Math.max(0, TABS.findIndex(([id]) => id === tab))} onChange={({ selectedIndex }) => go(TABS[selectedIndex][0])}>
      <PageShell title="Statistics" width="wide" breadcrumbs={[{ label: 'Administration' }]} actions={<Button kind="tertiary" size="md" renderIcon={ReportIcon} onClick={() => go('report')}>Create report</Button>}
        tabs={<TabList aria-label="Statistics">{TABS.map(([id, label]) => <Tab key={id}>{label}</Tab>)}</TabList>}>
        <Controls />
        <TabPanels>{TABS.map(([id]) => <TabPanel key={id} className="st-tab">{id === tab && page[id]}</TabPanel>)}</TabPanels>
        <JobsDialog />
      </PageShell>
    </Tabs>
  );
}
