import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { PageShell } from '../../app/PageShell';
import { InventoryRecycleBin } from './components/InventoryRecycleBin';
import { NoInventoryAccess } from './components/inventoryShared';
import { PageSectionTabs } from './components/machineParts';
import { ReceiveStockModal } from './dialogs/ReceiveStockModal';
import { ArticlesTab } from './inventory/ArticlesTab';
import { CategoriesTab } from './inventory/CategoriesTab';
import { GroupsTab } from './inventory/GroupsTab';
import type { InventorySection } from './shared/paths';
import { useCan } from './shared/useCan';
import { SpoolsTab } from './spools/SpoolsTab';
import { useWaitingSpools } from './spools/useWaitingSpools';
import './styles/inventory.scss';

/** Stock, spools, categories and what everything costs, all in one place. */
export function InventoryPage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const [receiving, setReceiving] = useState(false);
  const waiting = useWaitingSpools();
  const requested = params.get('tab');
  const canRead = can('inventory.read');
  const canReceive = can('inventory.receive');

  // Links and bookmarks of the former Filament, Consumables, Materials and Parts tabs land on Articles.
  if (['filament', 'consumables', 'materials', 'parts'].includes(requested ?? '')) {
    const next = new URLSearchParams(params);
    next.set('tab', 'articles');
    return <Navigate to={{ search: next.toString() }} replace />;
  }
  const sections: { id: InventorySection; label: string }[] = [
    ...(canRead
      ? [
          { id: 'articles' as const, label: 'Articles' },
          { id: 'spools' as const, label: waiting.length > 0 ? `Spools (${waiting.length} new)` : 'Spools' },
          { id: 'types' as const, label: 'Categories' },
        ]
      : []),
    ...(can('pricing.read') ? [{ id: 'groups' as const, label: 'Price groups' }] : []),
    ...(canRead ? [{ id: 'bin' as const, label: 'Recycle bin' }] : []),
  ];
  if (sections.length === 0)
    return (
      <PageShell title="Inventory" width="wide">
        <NoInventoryAccess />
      </PageShell>
    );
  // Tab values of the former page (materials, material-types, products) fall back to the first tab.
  const tab = sections.find((section) => section.id === requested)?.id ?? sections[0].id;
  const start = () => setReceiving(true);

  return (
    <PageShell
      title="Inventory"
      width="wide"
      tabs={
        <PageSectionTabs
          label="Inventory sections"
          guide="workshop-inventory-tabs"
          selected={tab}
          sections={sections}
          onChange={(id) => setParams(new URLSearchParams({ tab: id }), { replace: true })}
        />
      }
    >
      {tab === 'articles' && (
        <div data-guide="workshop-inventory-list">
          <ArticlesTab waiting={waiting.length} onReceive={start} />
        </div>
      )}
      {tab === 'spools' && (
        <div data-guide="workshop-spools-list">
          <SpoolsTab waiting={waiting} onReceive={canReceive ? start : undefined} />
        </div>
      )}
      {tab === 'types' && <CategoriesTab />}
      {tab === 'groups' && <GroupsTab />}
      {tab === 'bin' && <InventoryRecycleBin />}
      {receiving && (
        <ReceiveStockModal open onClose={() => setReceiving(false)} kind={tab === 'spools' ? 'filament' : undefined} />
      )}
    </PageShell>
  );
}
