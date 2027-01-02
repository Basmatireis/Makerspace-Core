import { useState } from 'react';
import { Tab, TabList, TabPanel, TabPanels, Tabs, Tag } from '@carbon/react';
import { useSearchParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { seen, type Go } from './Board';
import { Controls, FilterChips } from './parts';
import { Visitors } from './Visitors';
import { Machines } from './Machines';
import { Jobs } from './Jobs';
import { Money } from './Money';
import { Material } from './Material';
import { Explore } from './Explore';
import { Report } from './Report';

const TABS = [['visitors', 'Visitors'], ['machines', 'Machines'], ['jobs', 'Jobs'], ['money', 'Money'], ['material', 'Material'], ['explore', 'Explore'], ['report', 'Report']] as const;
const PAGES = { visitors: Visitors, machines: Machines, jobs: Jobs, money: Money, material: Material, explore: Explore, report: Report };
export function StatisticsPage() {
  const [params, setParams] = useSearchParams();
  const [target, setTarget] = useState<{ figure?: string; pick?: string; at: number }>(() => ({ at: 0, figure: seen.tab === params.get('tab') ? seen.figure : undefined }));
  const tab = params.get('tab') ?? 'visitors';
  const go: Go = (next, figure, pick) => { setTarget({ figure, pick, at: target.at + 1 }); setParams({ tab: next }); window.scrollTo(0, 0); };
  return (
    <Tabs selectedIndex={Math.max(0, TABS.findIndex(([id]) => id === tab))} onChange={({ selectedIndex }) => go(TABS[selectedIndex][0])}>
      <PageShell title="Statistics" titleAdornment={<Tag size="sm" type="blue">Sample data</Tag>} width="wide" className="st-page" actions={<Controls />}
        tabs={<TabList aria-label="Statistics">{TABS.map(([id, label]) => <Tab key={id}>{label}</Tab>)}</TabList>}>
        <FilterChips />
        <TabPanels>{TABS.map(([id]) => { const Content = PAGES[id]; return <TabPanel key={id} className="st-tab">{id === tab && <Content key={target.at} figure={target.figure} pick={target.pick} go={go} />}</TabPanel>; })}</TabPanels>
      </PageShell>
    </Tabs>
  );
}
