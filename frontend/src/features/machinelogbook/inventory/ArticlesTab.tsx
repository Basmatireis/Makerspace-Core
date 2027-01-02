import { LoadingSkeleton } from '../../../app/LoadingSkeleton';
import { useState } from 'react';
import { Button, TableCell } from '@carbon/react';
import { Add, DocumentPdf } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { Material, MaterialUnit } from '../../../api/generated/models';
import {
  ArticleDialogs,
  useArticlePermissions,
  useSelectedRow,
  type ArticleDialog,
} from '../components/articleActions';
import { kindNames, stockStateOptions } from '../components/inventoryShared';
import { allMaterialsQuery } from '../inventoryQueries';
import { processesQuery } from '../queries';
import {
  DirectoryTable,
  textOptionId,
  textOptions,
  useUrlState,
  type Column,
  type Option,
} from '../shared/DirectoryTable';
import { QueryBoundary } from '../shared/QueryBoundary';
import { useCan } from '../shared/useCan';
import { articleUnitLabel } from '../units';
import { ArticleSide, type ArticleTab } from './ArticleSide';
import { colorsOf, Swatch } from './colour';
import { byColour } from './colourOrder';
import { Figure } from './Figure';
import { ListAndSide } from './ListAndSide';
import { MaterialArt } from './MaterialArt';
import { PriceListModal } from './PriceListModal';
import { priceDecimals, PriceFigure } from './PriceLines';
import { articleCount, BELOW_COST, isLow, stockSum, useArticlePrices } from './stock';
import { TodoSide } from './TodoSide';

const SHOW_FILTER = {
  key: 'show',
  label: 'Show only',
  options: [
    { id: 'none', label: 'Without a price' },
    { id: 'loss', label: BELOW_COST },
  ],
};
const LARGE_UNITS: readonly MaterialUnit[] = ['kg', 'm', 'm2', 'l'];
const DECIMALS = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ORDER = byColour<Material>((article) => article.name);
const WHOLE = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
/** Every row of a unit has the same number of decimals, so that numbers and units line up. The panel is exact. */
const amountOf = (article: Material) =>
  (LARGE_UNITS.includes(article.unit) ? DECIMALS : WHOLE).format(Number(article.quantity));

function Articles({ articles, waiting, onReceive }: { articles: Material[]; waiting: number; onReceive: () => void }) {
  const can = useCan();
  const allowed = useArticlePermissions();
  const prices = useArticlePrices();
  const [, setParams] = useSearchParams();
  const [selected, select] = useSelectedRow();
  // The tab stays while one goes through several articles.
  const [tab, setTab] = useState<ArticleTab>('price');
  const [printing, setPrinting] = useState(false);
  const [dialog, setDialog] = useState<ArticleDialog | null>(null);
  // Plain parameters (q, stock, type, ...) so a link can name a filter without knowing the tab.
  const url = useUrlState('');
  const [typeIds, makers, places, processIds, stockIds, show] = [
    'type',
    'manufacturer',
    'location',
    'process',
    'stock',
    'show',
  ].map(url.list);
  const showInactive = url.get('inactive') === '1';
  const processes = useQuery({ ...processesQuery(), enabled: can('machines.read') });

  const rows = articles.filter(
    (row) =>
      (showInactive || row.active) &&
      (typeIds.length === 0 || typeIds.includes(row.materialTypeId)) &&
      (makers.length === 0 || makers.includes(textOptionId(row.manufacturer ?? ''))) &&
      (places.length === 0 || places.includes(textOptionId(row.storageLocation ?? ''))) &&
      (processIds.length === 0 ||
        processIds.some((id) => (prices.typeOf(row)?.processIds as string[] | undefined)?.includes(id))) &&
      (stockIds.length === 0 || stockIds.includes(row.stockState)) &&
      (show.length === 0 ||
        (show.includes('low') && isLow(row)) ||
        (show.includes('none') && prices.priceOf(row) === null) ||
        (show.includes('loss') && prices.isLoss(row))),
  );
  const decimals = priceDecimals(articles.map(prices.priceOf));
  const current = articles.find((article) => article.id === selected);
  const toggle = (id: string) => select(id === selected ? null : id);
  // In the order staff set for the types.
  const typeOrder = new Map(prices.types.map((type, index) => [type.id as string, index]));
  const typeOptions: Option[] = [...new Map(articles.map((row) => [row.materialTypeId, row.materialTypeName]))]
    .map(([id, label]) => ({ id: id as string, label }))
    .sort((a, b) => (typeOrder.get(a.id) ?? 0) - (typeOrder.get(b.id) ?? 0));
  const makerOptions = textOptions(articles.map((row) => row.manufacturer));
  const placeOptions = textOptions(articles.map((row) => row.storageLocation));

  const columns: Column<Material>[] = [
    {
      key: 'name',
      header: 'Name',
      className: 'inv-named',
      sortValue: (row) => row.name,
      render: (row) => (
        <span className="inv-name">
          <Swatch colors={colorsOf([row])} label={row.colorName} />
          <button
            type="button"
            className={`mj-link-button cds--link${row.id === selected ? ' inv-row-selected' : ''}`}
            aria-current={row.id === selected ? 'true' : undefined}
            onClick={() => toggle(row.id)}
          >
            {row.name}
          </button>
          {!row.active && <span className="mj-secondary">Inactive</span>}
        </span>
      ),
    },
    {
      key: 'manufacturer',
      header: 'Manufacturer',
      narrow: true,
      className: 'inv-roomy',
      sortValue: (row) => row.manufacturer ?? '',
      render: (row) => row.manufacturer || '—',
    },
    {
      key: 'stock',
      header: 'Stock',
      sortValue: (row) => Number(row.quantity),
      firstDirection: 'DESC',
      render: (row) => (
        <Figure text={amountOf(row)} digits={5} warning={isLow(row) ? 'Running low' : undefined}>
          {' '}
          {articleUnitLabel(row.unit, row.countLabel)}
        </Figure>
      ),
    },
    {
      key: 'price',
      header: 'Price',
      sortValue: (row) => prices.priceOf(row) ?? -1,
      render: (row) => (
        <PriceFigure
          price={prices.priceOf(row)}
          decimals={decimals}
          unit={articleUnitLabel(row.unit, row.countLabel)}
          warning={prices.isLoss(row) ? BELOW_COST : undefined}
        />
      ),
    },
    {
      key: 'location',
      header: 'Location',
      narrow: true,
      className: 'inv-roomy',
      sortValue: (row) => row.storageLocation ?? '',
      render: (row) => row.storageLocation || '—',
    },
  ];

  const head = (typeId: string) => {
    const mine = articles.filter((article) => article.active && article.materialTypeId === typeId);
    const [first] = articles.filter((article) => article.materialTypeId === typeId);
    const sum = stockSum(mine);
    return (
      <TableCell colSpan={columns.length}>
        <div className="inv-head">
          <MaterialArt kind={first.kind} name={first.materialTypeName} colors={colorsOf(mine)} size={40} />
          <h2>{first.materialTypeName}</h2>
          <span>{[articleCount(mine.length), sum].filter(Boolean).join(' · ')}</span>
        </div>
      </TableCell>
    );
  };

  return (
    <>
      <ListAndSide
        chosen={current !== undefined}
        label="Article details"
        side={
          current ? (
            <ArticleSide
              key={current.id}
              article={current}
              articles={articles}
              prices={prices}
              tab={tab}
              onTab={setTab}
              onClose={() => select(null)}
              onAction={setDialog}
            />
          ) : (
            <TodoSide
              articles={articles.filter((article) => article.active)}
              prices={prices}
              waiting={waiting}
              onPick={select}
              onAll={(filter) =>
                url.set(
                  filter === 'low'
                    ? { stock: 'low_stock,empty', show: null, type: null }
                    : { show: filter, stock: null, type: null },
                )
              }
              onWaiting={() => setParams({ tab: 'spools' })}
            />
          )
        }
      >
        <DirectoryTable
          id="articles"
          urlPrefix=""
          label="Articles"
          columns={columns}
          rows={rows}
          totalCount={articles.length}
          searchText={(row) =>
            [
              row.displayId,
              row.name,
              row.materialTypeName,
              kindNames[row.kind],
              row.variant,
              row.colorName,
              row.manufacturer,
              row.storageLocation,
              row.notes,
            ]
              .filter(Boolean)
              .join(' ')
          }
          defaultSort={ORDER}
          pageSizes={[50, 100]}
          onRowClick={(row) => toggle(row.id)}
          groups={{
            of: (row) => row.materialTypeId,
            head,
            rank: (row) => typeOrder.get(row.materialTypeId) ?? typeOrder.size,
          }}
          toolbarAction={
            <>
              {can('pricing.read') && (
                <Button kind="ghost" renderIcon={DocumentPdf} onClick={() => setPrinting(true)}>
                  Price list
                </Button>
              )}
              {allowed.receive && (
                <Button renderIcon={Add} onClick={onReceive} data-guide="workshop-receive-stock">
                  Receive stock
                </Button>
              )}
            </>
          }
          filterCategories={[
            { key: 'stock', label: 'Stock state', options: stockStateOptions },
            { key: 'location', label: 'Location', options: placeOptions },
            { key: 'type', label: 'Category', options: typeOptions },
            { key: 'manufacturer', label: 'Manufacturer', options: makerOptions },
            ...(processes.data
              ? [
                  {
                    key: 'process',
                    label: 'Machine use',
                    options: processes.data.items.map(({ id, name }) => ({ id, label: name })),
                  },
                ]
              : []),
            SHOW_FILTER,
            { key: 'inactive', label: 'Show', options: [{ id: '1', label: 'Inactive articles' }] },
          ]}
          empty={{
            title: 'No articles yet',
            description: 'Receive stock to add articles to the inventory. Quantities and costs are tracked from there.',
            action: allowed.receive ? (
              <Button kind="tertiary" onClick={onReceive}>
                Receive stock
              </Button>
            ) : undefined,
          }}
        />
      </ListAndSide>
      {printing && (
        <PriceListModal
          unpriced={articles.filter((row) => row.active && prices.priceOf(row) === null).map((row) => row.name)}
          onClose={() => setPrinting(false)}
        />
      )}
      {current && (
        <ArticleDialogs
          material={current}
          dialog={dialog}
          onClose={() => setDialog(null)}
          onDeleted={() => select(null)}
        />
      )}
    </>
  );
}

/** The articles under a heading per material or category, with everything about the chosen one beside them. */
export function ArticlesTab(props: { waiting: number; onReceive: () => void }) {
  const query = useQuery(allMaterialsQuery());
  return (
    <QueryBoundary
      query={query}
      loading={<LoadingSkeleton kind="list-panel" label="Loading" />}
      errorMessage="The inventory could not be loaded."
    >
      {(data) => <Articles {...props} articles={data.items} />}
    </QueryBoundary>
  );
}
