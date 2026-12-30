import { useState } from 'react';
import { Button, TableCell } from '@carbon/react';
import { Add } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { Material, MaterialKind, MaterialType } from '../../../api/generated/models';
import { DetailPanel } from '../../../app/components/DetailPanel';
import { useWebsiteMaterial } from '../../website/inventory';
import { useSelectedRow } from '../components/articleActions';
import { articleKinds, kindNames, unitLabel } from '../components/inventoryShared';
import { DeleteMaterialTypeModal } from '../dialogs/DeleteMaterialTypeModal';
import { KindChoiceModal } from '../dialogs/KindChoiceModal';
import { MaterialTypeFormModal } from '../dialogs/MaterialTypeFormModal';
import { MaterialTypeOrderModal } from '../dialogs/MaterialTypeOrderModal';
import { allMaterialsQuery, materialTypesQuery } from '../inventoryQueries';
import { processesQuery } from '../queries';
import { DirectoryTable, useUrlState, type Column } from '../shared/DirectoryTable';
import { QueryBoundary } from '../shared/QueryBoundary';
import { useCan } from '../shared/useCan';
import { CategorySide } from './CategorySide';
import { colorsOf } from './colour';
import { ListAndSide } from './ListAndSide';
import { MaterialArt } from './MaterialArt';
import { priceDecimals, PriceFigure } from './PriceLines';
import { rateFor, typeLevel } from './prices';
import { BELOW_COST, useArticlePrices } from './stock';

type Dialog =
  | { name: 'choose' }
  | { name: 'order' }
  | { name: 'form'; kind?: MaterialKind; type?: MaterialType }
  | { name: 'delete'; type: MaterialType };

const choiceLabels: Record<MaterialKind, string> = {
  filament: 'Filament material type',
  consumable: 'Consumable material type',
  part: 'Part category',
};

function Categories({ types, articles }: { types: MaterialType[]; articles: Material[] }) {
  const can = useCan();
  const canManage = can('inventory.articles.manage');
  const prices = useArticlePrices();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [selected, select] = useSelectedRow();
  const processes = useQuery({ ...processesQuery(), enabled: can('machines.read') });
  const processNames = new Map((processes.data?.items ?? []).map((item) => [item.id, item.name]));
  // Without permission to read processes the column and filter stay out; the links themselves are unaffected.
  const processLabels = (row: MaterialType) =>
    row.processIds.map((id) => processNames.get(id)).filter((name): name is string => Boolean(name));
  const website = useWebsiteMaterial();
  const websiteGroup = (row: MaterialType) => {
    const slug = website?.types.find((type) => type.id === row.id)?.group;
    const name = website?.groups.find((group) => group.slug === slug)?.name;
    return name && (name.en ?? name.de);
  };
  const url = useUrlState('');
  const [processIds, statusIds, show] = ['process', 'status', 'show'].map(url.list);

  const articlesOf = (row: MaterialType) =>
    articles.filter((article) => article.active && article.materialTypeId === row.id);
  const priceOf = (row: MaterialType) => (prices.book ? rateFor(prices.book, [typeLevel(row)]) : null);
  const isMissing = (row: MaterialType) =>
    articlesOf(row).length === 0
      ? priceOf(row) === null
      : articlesOf(row).some((article) => prices.priceOf(article) === null);
  const isLoss = (row: MaterialType) => prices.sharing(articlesOf(row), typeLevel(row)).some(prices.isLoss);
  const rows = types.filter(
    (row) =>
      (processIds.length === 0 || processIds.some((id) => (row.processIds as string[]).includes(id))) &&
      (statusIds.length === 0 || statusIds.includes(row.active ? 'active' : 'inactive')) &&
      (show.length === 0 ||
        (show.includes('none') && isMissing(row)) ||
        (show.includes('loss') && articlesOf(row).some(prices.isLoss))),
  );
  const decimals = priceDecimals(types.map(priceOf));
  const current = types.find((type) => type.id === selected);
  const toggle = (id: string) => select(id === selected ? null : id);
  const close = () => setDialog(null);

  const columns: Column<MaterialType>[] = [
    {
      key: 'name',
      header: 'Name',
      sortValue: (row) => row.name,
      render: (row) => (
        <span className="inv-name">
          <MaterialArt kind={row.kind} name={row.name} colors={colorsOf(articlesOf(row))} size={32} />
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
      key: 'variants',
      header: 'Variants',
      narrow: true,
      className: 'inv-roomy',
      render: (row) => row.variants.map((variant) => variant.name).join(', ') || '—',
    },
    ...(processes.data
      ? [
          {
            key: 'processes',
            header: 'Processes',
            narrow: true,
            className: 'inv-roomy',
            render: (row: MaterialType) => processLabels(row).join(', ') || '—',
          },
        ]
      : []),
    ...(website?.groups.length
      ? [
          {
            key: 'website',
            header: 'Website',
            narrow: true,
            className: 'inv-roomy',
            sortValue: (row: MaterialType) => websiteGroup(row) ?? '',
            render: (row: MaterialType) => websiteGroup(row) ?? '—',
          },
        ]
      : []),
    {
      key: 'articles',
      header: 'Articles',
      narrow: true,
      sortValue: (row) => row.materialCount,
      firstDirection: 'DESC',
      render: (row) => row.materialCount,
    },
    ...(prices.book
      ? [
          {
            key: 'price',
            header: 'Price',
            sortValue: (row: MaterialType) => priceOf(row) ?? -1,
            render: (row: MaterialType) =>
              priceOf(row) === null && !isMissing(row) ? (
                <span className="mj-secondary">Per {row.variants.length > 0 ? 'variant' : 'article'}</span>
              ) : (
                <PriceFigure
                  price={priceOf(row)}
                  decimals={decimals}
                  unit={unitLabel(row.unit)}
                  warning={isLoss(row) ? BELOW_COST : undefined}
                />
              ),
          },
        ]
      : []),
  ];

  return (
    <>
      <ListAndSide
        chosen={current !== undefined}
        label="Category details"
        side={
          current ? (
            <CategorySide
              key={current.id}
              type={current}
              articles={articlesOf(current)}
              prices={prices}
              onEdit={canManage ? () => setDialog({ name: 'form', type: current }) : undefined}
              onDelete={canManage ? () => setDialog({ name: 'delete', type: current }) : undefined}
              onClose={() => select(null)}
            />
          ) : (
            <DetailPanel className="inv-side inv-none">
              <p>Pick a category to see and change its price.</p>
            </DetailPanel>
          )
        }
      >
        <DirectoryTable
          id="types"
          urlPrefix=""
          label="Types and categories"
          pageSizes={[50, 100]}
          columns={columns}
          rows={rows}
          totalCount={types.length}
          searchText={(row) =>
            [
              row.name,
              row.code,
              kindNames[row.kind],
              ...row.variants.map((variant) => variant.name),
              ...processLabels(row),
            ].join(' ')
          }
          // No column has this key: the rows stay in the order staff set until a header is chosen.
          defaultSort={{ key: 'order', direction: 'ASC' }}
          onRowClick={(row) => toggle(row.id)}
          groups={{
            of: (row) => row.kind,
            head: (kind) => (
              <TableCell colSpan={columns.length}>
                <div className="inv-head">
                  <h2>{kindNames[kind as MaterialKind]}</h2>
                </div>
              </TableCell>
            ),
            rank: (row) => articleKinds.indexOf(row.kind),
          }}
          filterCategories={[
            {
              key: 'show',
              label: 'Show only',
              options: [
                { id: 'none', label: 'Without a price' },
                { id: 'loss', label: BELOW_COST },
              ],
            },
            ...(processes.data
              ? [
                  {
                    key: 'process',
                    label: 'Process',
                    options: processes.data.items.map(({ id, name }) => ({ id, label: name })),
                  },
                ]
              : []),
            {
              key: 'status',
              label: 'Status',
              options: [
                { id: 'active', label: 'Active' },
                { id: 'inactive', label: 'Inactive' },
              ],
            },
          ]}
          toolbarAction={
            canManage ? (
              <>
                <Button kind="ghost" disabled={types.length < 2} onClick={() => setDialog({ name: 'order' })}>
                  Change order
                </Button>
                <Button renderIcon={Add} onClick={() => setDialog({ name: 'choose' })}>
                  New type or category
                </Button>
              </>
            ) : undefined
          }
          empty={{
            title: 'No types or categories yet',
            description: 'Material types group filament and consumables; part categories group parts.',
          }}
        />
      </ListAndSide>
      {dialog?.name === 'choose' && (
        <KindChoiceModal
          heading="New type or category"
          kinds={articleKinds}
          labels={choiceLabels}
          onClose={close}
          onChoose={(kind) => setDialog({ name: 'form', kind })}
        />
      )}
      {dialog?.name === 'order' && <MaterialTypeOrderModal types={types} onClose={close} />}
      {dialog?.name === 'form' && (
        <MaterialTypeFormModal
          open
          onClose={close}
          materialType={dialog.type}
          kind={dialog.kind}
          onDelete={dialog.type ? () => setDialog({ name: 'delete', type: dialog.type as MaterialType }) : undefined}
        />
      )}
      {dialog?.name === 'delete' && <DeleteMaterialTypeModal materialType={dialog.type} onClose={close} />}
    </>
  );
}

/** Material types and part categories, with the price their articles share. */
export function CategoriesTab() {
  const types = useQuery(materialTypesQuery());
  const articles = useQuery(allMaterialsQuery());
  return (
    <QueryBoundary query={types} errorMessage="The types could not be loaded.">
      {(items) => <Categories types={items} articles={articles.data?.items ?? []} />}
    </QueryBoundary>
  );
}
