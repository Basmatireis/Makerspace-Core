import { useState } from 'react';
import { Button, OverflowMenuItem, Tab, TabList, TabPanel, TabPanels, Tabs } from '@carbon/react';
import { Add, Location, Scales, Subtract, WarningAltFilled } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type { FilamentSpool, Material } from '../../../api/generated/models';
import { DetailPanel } from '../../../app/components/DetailPanel';
import { useArticlePermissions, type ArticleDialog } from '../components/articleActions';
import { formatGrams, formatQuantity, isFilament } from '../components/inventoryShared';
import { remainingOf, spoolPercent, whereText } from '../components/spoolShared';
import { allTransactionsQuery } from '../inventoryQueries';
import { inventorySelectionPath, machineLogbookPaths } from '../shared/paths';
import { allSpoolsQuery } from '../spoolData';
import { ArticleDetails } from './ArticleDetails';
import { ArticlePrice } from './ArticlePrice';
import { colorsOf } from './colour';
import { History } from './History';
import { drawingOf, MaterialArt } from './MaterialArt';
import { PanelHero } from './PanelHero';
import { isLow, type ArticlePrices } from './stock';
import { StockBooking, type BookingKind } from './StockBooking';

export type ArticleTab = 'price' | 'spools' | 'history' | 'details';

function lasts(article: Material) {
  const days = Number(article.quantity) / (Number(article.recentConsumption) / 30);
  if (days < 14) return `about ${Math.max(1, Math.round(days))} ${Math.round(days) <= 1 ? 'day' : 'days'}`;
  if (days < 70) return `about ${Math.round(days / 7)} weeks`;
  return days < 365 ? `about ${Math.round(days / 30)} months` : 'a year or more';
}

/** How much there is, how long it lasts, and a bar with the minimum on it. */
function StockBlock({ article }: { article: Material }) {
  const quantity = Number(article.quantity);
  const minimum = article.lowStockThreshold == null ? null : Number(article.lowStockThreshold);
  const full = Math.max(quantity, (minimum ?? 0) * 3) || 1;
  const low = isLow(article);
  const text = (value: string | number) => formatQuantity(value, article.unit, article.countLabel);
  const share = (value: number) => `${(value / full) * 100}%`;
  return (
    <section className="inv-stock">
      <p>
        <b>{text(quantity)}</b>
        <span>
          <Location aria-hidden="true" />
          {article.storageLocation || 'No place'}
        </span>
      </p>
      <div className={`inv-bar${low ? ' is-low' : ''}`} aria-hidden="true">
        <i style={{ inlineSize: share(quantity) }} />
        {minimum !== null && minimum > 0 && <u style={{ insetInlineStart: share(minimum) }} />}
      </div>
      <p className="inv-note">
        {low && <WarningAltFilled aria-hidden="true" />}
        {low
          ? `At or below the minimum of ${text(minimum ?? 0)}`
          : quantity > 0 && Number(article.recentConsumption) > 0
            ? `Lasts ${lasts(article)}`
            : 'Nothing used lately'}
        <span>{text(article.recentConsumption)} used in 30 days</span>
      </p>
    </section>
  );
}

function ArticleSpools({ article, spools }: { article: Material; spools: readonly FilamentSpool[] | undefined }) {
  if (!spools) return <p className="inv-quiet">Loading spools…</p>;
  const loose = Number(article.unassignedQuantity);
  if (spools.length === 0 && loose <= 0) return <p className="inv-quiet">No spools.</p>;
  return (
    <>
      <ul className="inv-spools">
        {spools.map((spool) => (
          <li key={spool.id}>
            <Link to={inventorySelectionPath('spools', spool.id)}>
              <b>{spool.displayId}</b>
              <span>{whereText(spool)}</span>
              <span>{formatGrams(remainingOf(spool))}</span>
              <i aria-hidden="true">
                <i style={{ inlineSize: `${spoolPercent(spool)}%`, background: article.colorHex ?? undefined }} />
              </i>
            </Link>
          </li>
        ))}
      </ul>
      {loose > 0 && (
        <p className="inv-note">
          Not on a spool yet<span>{formatGrams(loose)}</span>
        </p>
      )}
    </>
  );
}

/** Everything about one article, beside the list: stock and bookings on top, prices, spools, history and details below. */
export function ArticleSide({
  article,
  articles,
  prices,
  tab,
  onTab,
  onClose,
  onAction,
}: {
  article: Material;
  articles: readonly Material[];
  prices: ArticlePrices;
  tab: ArticleTab;
  onTab: (tab: ArticleTab) => void;
  onClose: () => void;
  onAction: (dialog: ArticleDialog) => void;
}) {
  const allowed = useArticlePermissions();
  const navigate = useNavigate();
  const [booking, setBooking] = useState<BookingKind | null>(null);
  const filament = isFilament(article);
  const spools = useQuery({
    ...allSpoolsQuery({ materialId: article.id, lifecycle: 'active' }),
    enabled: filament,
  });
  const history = useQuery(allTransactionsQuery(article.id));
  const tabs: { id: ArticleTab; label: string }[] = [
    { id: 'price', label: 'Price' },
    ...(filament ? [{ id: 'spools' as const, label: `Spools ${spools.data?.length ?? ''}`.trim() }] : []),
    { id: 'history', label: 'History' },
    { id: 'details', label: 'Details' },
  ];
  const at = Math.max(
    0,
    tabs.findIndex((item) => item.id === tab),
  );
  const current = tabs[at].id;
  const bookings = [
    allowed.receive && { kind: 'receive' as const, label: 'Receive', icon: Add },
    allowed.consume && { kind: 'take' as const, label: 'Take out', icon: Subtract },
    allowed.correct && { kind: 'count' as const, label: 'Count', icon: Scales },
  ].filter((item) => item !== false);

  return (
    <DetailPanel className="inv-side">
      <PanelHero
        color={article.colorHex}
        art={
          drawingOf(article.kind, article.materialTypeName) && (
            <MaterialArt kind={article.kind} name={article.materialTypeName} colors={colorsOf([article])} size={104} />
          )
        }
        title={article.name}
        subtitle={[article.manufacturer, article.displayId, !article.active && 'inactive'].filter(Boolean).join(' · ')}
        onClose={onClose}
        menu={[
          <OverflowMenuItem
            key="open"
            itemText="Open article page"
            onClick={() => void navigate(machineLogbookPaths.material(article.id))}
          />,
          filament && allowed.register && (
            <OverflowMenuItem key="register" itemText="Register spool" onClick={() => onAction({ name: 'register' })} />
          ),
          allowed.manage && (
            <OverflowMenuItem key="edit" itemText="Edit article" onClick={() => onAction({ name: 'edit' })} />
          ),
          allowed.delete && (
            <OverflowMenuItem
              key="delete"
              itemText="Delete article"
              isDelete
              hasDivider
              onClick={() => onAction({ name: 'delete' })}
            />
          ),
        ]}
      />
      <StockBlock article={article} />
      {booking ? (
        <StockBooking
          key={booking}
          article={article}
          spools={spools.data ?? []}
          kind={booking}
          onClose={() => setBooking(null)}
        />
      ) : (
        <>
          {bookings.length > 0 && (
            <div className="inv-acts">
              {bookings.map((item, index) => (
                <Button
                  key={item.kind}
                  size="md"
                  kind={index === 0 ? 'primary' : 'tertiary'}
                  renderIcon={item.icon}
                  onClick={() => setBooking(item.kind)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          )}
          <Tabs selectedIndex={at} onChange={({ selectedIndex }) => onTab(tabs[selectedIndex].id)}>
            <TabList aria-label="Article" fullWidth>
              {tabs.map((item) => (
                <Tab key={item.id}>{item.label}</Tab>
              ))}
            </TabList>
            <TabPanels>
              {tabs.map((item) => (
                <TabPanel key={item.id} className="inv-tabbed">
                  {item.id === current && (
                    <>
                      {item.id === 'price' && (
                        <ArticlePrice key={article.id} article={article} articles={articles} prices={prices} />
                      )}
                      {item.id === 'spools' && <ArticleSpools article={article} spools={spools.data} />}
                      {item.id === 'history' && (
                        <History
                          entries={history.data}
                          failed={history.isError}
                          unit={article.unit}
                          countLabel={article.countLabel}
                        />
                      )}
                      {item.id === 'details' && <ArticleDetails article={article} />}
                    </>
                  )}
                </TabPanel>
              ))}
            </TabPanels>
          </Tabs>
        </>
      )}
    </DetailPanel>
  );
}
