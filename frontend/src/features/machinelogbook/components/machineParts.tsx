/* eslint-disable react-refresh/only-export-components -- small helpers of the Workshop pages belong together */
import { Tab, TabList, TabPanel, TabPanels, Tabs } from '@carbon/react';
import type { PrinterLiveStatusSnapshot } from '../../../api/generated/models';
import '../shared/shared.scss';

type PageSection = { id: string; label: string };

/**
 * Page-level tabs under the page title (PageShell `tabs`): Carbon line tabs whose sections render below the header
 * instead of in tab panels.
 */
export function PageSectionTabs({
  sections,
  selected,
  onChange,
  label,
  guide,
}: {
  sections: PageSection[];
  selected: string;
  onChange: (id: string) => void;
  label: string;
  /** The `data-guide` name of the tab bar, so guided tours can point at it. */
  guide?: string;
}) {
  return (
    <div className="mj-page-tabs" data-guide={guide}>
      <Tabs
        selectedIndex={Math.max(
          0,
          sections.findIndex((section) => section.id === selected),
        )}
        onChange={({ selectedIndex }) => onChange(sections[selectedIndex].id)}
      >
        <TabList aria-label={label}>
          {sections.map((section) => (
            <Tab key={section.id}>{section.label}</Tab>
          ))}
        </TabList>
        {/* Carbon tabs point aria-controls at a panel; the sections render below the header, so the panels stay empty. */}
        <TabPanels>
          {sections.map((section) => (
            <TabPanel key={section.id} className="mj-page-tabs__panel" />
          ))}
        </TabPanels>
      </Tabs>
    </div>
  );
}

/** "222 °C / 215 °C · bed 60 °C": the temperatures a printer reports, or null when it reports none. */
export function temperaturesText(status: PrinterLiveStatusSnapshot): string | null {
  const nozzles = status.temperatures.extruders
    .map((extruder) => extruder.currentC)
    .filter((value): value is number => value != null)
    .map((value) => `${Math.round(value)} °C`);
  const parts = [
    nozzles.length ? `nozzle ${nozzles.join(' / ')}` : null,
    status.temperatures.bedC != null ? `bed ${Math.round(status.temperatures.bedC)} °C` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}
