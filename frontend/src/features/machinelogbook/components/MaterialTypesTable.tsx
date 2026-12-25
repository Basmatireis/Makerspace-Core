import { useState, type ReactNode } from 'react';
import { Button, Link as CarbonLink, Tag } from '@carbon/react';
import { Add } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { MaterialKind, MaterialType } from '../../../api/generated/models';
import { DeleteMaterialTypeModal } from '../dialogs/DeleteMaterialTypeModal';
import { KindChoiceModal } from '../dialogs/KindChoiceModal';
import { MaterialTypeOrderModal } from '../dialogs/MaterialTypeOrderModal';
import { MaterialTypeFormModal } from '../dialogs/MaterialTypeFormModal';
import { materialTypesQuery } from '../inventoryQueries';
import { processesQuery } from '../queries';
import { useCan } from '../shared/useCan';
import { useWebsiteMaterial } from '../../website/inventory';
import { DirectoryTable, useUrlState, type Column } from '../shared/DirectoryTable';
import { QueryBoundary } from '../shared/QueryBoundary';
import { ArticleKindTag, articleKinds, kindNames, unitLabel } from './inventoryShared';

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

function TypesTable({
  types,
  canManage,
  switcher,
}: {
  types: MaterialType[];
  canManage: boolean;
  switcher?: ReactNode;
}) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const can = useCan();
  const processes = useQuery({ ...processesQuery(), enabled: can('machines.read') });
  const processNames = new Map((processes.data?.items ?? []).map((item) => [item.id, item.name]));
  const website = useWebsiteMaterial();
  const websiteGroup = (row: MaterialType) => {
    const slug = website?.types.find((type) => type.id === row.id)?.group;
    const name = website?.groups.find((group) => group.slug === slug)?.name;
    return name && (name.en ?? name.de);
  };
  // Without permission to read processes the column and filter stay out; the links themselves are unaffected.
  const processLabels = (row: MaterialType) =>
    row.processIds.map((id) => processNames.get(id)).filter((name): name is string => Boolean(name));
  const url = useUrlState('');
  const kindIds = url.list('kind');
  const processIds = url.list('process');
  const statusIds = url.list('status');
  const rows = types.filter(
    (row) =>
      (kindIds.length === 0 || kindIds.includes(row.kind)) &&
      (processIds.length === 0 || processIds.some((id) => row.processIds.includes(id))) &&
      (statusIds.length === 0 || statusIds.includes(row.active ? 'active' : 'inactive')),
  );
  const close = () => setDialog(null);

  const columns: Column<MaterialType>[] = [
    {
      key: 'name',
      header: 'Name',
      sortValue: (row) => row.name,
      render: (row) =>
        canManage ? (
          <CarbonLink
            as="button"
            type="button"
            className="mj-link-button"
            onClick={() => setDialog({ name: 'form', type: row })}
          >
            {row.name}
          </CarbonLink>
        ) : (
          row.name
        ),
    },
    {
      key: 'code',
      header: 'Code',
      sortValue: (row) => row.code,
      render: (row) => <span className="inv-mono">{row.code}</span>,
    },
    {
      key: 'kind',
      header: 'Kind',
      sortValue: (row) => row.kind,
      render: (row) => <ArticleKindTag kind={row.kind} />,
    },
    { key: 'unit', header: 'Unit', narrow: true, sortValue: (row) => row.unit, render: (row) => unitLabel(row.unit) },
    {
      key: 'machineUse',
      header: 'Machine use',
      narrow: true,
      sortValue: (row) => (row.machineUse ? 0 : 1),
      render: (row) => (row.machineUse ? 'Yes' : <span className="mj-secondary">Not used in machine runs</span>),
    },
    {
      key: 'processes',
      header: 'Processes',
      narrow: true,
      render: (row) => processLabels(row).join(', ') || '—',
    },
    {
      key: 'variants',
      header: 'Variants',
      render: (row) => row.variants.map((variant) => variant.name).join(', ') || '—',
    },
    {
      key: 'articles',
      header: 'Articles',
      narrow: true,
      sortValue: (row) => row.materialCount,
      firstDirection: 'DESC',
      render: (row) => row.materialCount,
    },
    {
      key: 'rules',
      header: 'Price rules',
      narrow: true,
      sortValue: (row) => row.pricingRuleCount,
      firstDirection: 'DESC',
      render: (row) => row.pricingRuleCount,
    },
    ...(website?.groups.length
      ? [
          {
            key: 'website',
            header: 'Website',
            narrow: true,
            sortValue: (row: MaterialType) => websiteGroup(row) ?? '',
            render: (row: MaterialType) => websiteGroup(row) ?? '—',
          },
        ]
      : []),
    {
      key: 'status',
      header: 'Status',
      sortValue: (row) => (row.active ? 0 : 1),
      render: (row) => (
        <Tag type={row.active ? 'green' : 'gray'} size="sm">
          {row.active ? 'Active' : 'Inactive'}
        </Tag>
      ),
    },
  ];

  return (
    <>
      <DirectoryTable
        switcher={switcher}
        id="types"
        urlPrefix=""
        label="Types and categories"
        columns={columns}
        rows={rows}
        totalCount={types.length}
        searchText={(row) =>
          [
            row.name,
            row.code,
            kindNames[row.kind],
            row.machineUse ? 'Machine use' : '',
            ...row.variants.map((variant) => variant.name),
            unitLabel(row.unit),
            ...processLabels(row),
            row.active ? 'Active' : 'Inactive',
          ].join(' ')
        }
        // No column has this key: the rows stay in the order staff set until a header is chosen.
        defaultSort={{ key: 'order', direction: 'ASC' }}
        onRowClick={canManage ? (row) => setDialog({ name: 'form', type: row }) : undefined}
        filterCategories={[
          { key: 'kind', label: 'Kind', options: articleKinds.map((id) => ({ id, label: choiceLabels[id] })) },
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

export function MaterialTypesTable(props: Omit<Parameters<typeof TypesTable>[0], 'types'>) {
  const query = useQuery(materialTypesQuery());
  return (
    <QueryBoundary query={query} errorMessage="The types could not be loaded.">
      {(types) => <TypesTable {...props} types={types} />}
    </QueryBoundary>
  );
}
