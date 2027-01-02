import { LoadingSkeleton } from '../../../app/LoadingSkeleton';
import { useState, type ComponentProps } from 'react';
import { Button, SkeletonText, TableCell } from '@carbon/react';
import { Add } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import type {
  DetectedSpoolTag,
  FilamentSpool,
  Material,
  MaterialType,
  PrinterProfile,
} from '../../../api/generated/models';
import { DetailPanel } from '../../../app/components/DetailPanel';
import { slotRows } from '../../machines/filamentModel';
import { useSelectedRow } from '../components/articleActions';
import { formatGrams } from '../components/inventoryShared';
import { SpoolDialogs, type SpoolDialog } from '../components/spoolActions';
import { LOW_PERCENT, mountText, remainingOf, spoolPercent } from '../components/spoolShared';
import { detectedSlotText, type WaitingSpool } from '../detectedSpools';
import { colorsOf, Swatch } from '../inventory/colour';
import { byColour } from '../inventory/colourOrder';
import { ListAndSide } from '../inventory/ListAndSide';
import { MaterialArt } from '../inventory/MaterialArt';
import { PanelHero } from '../inventory/PanelHero';
import { materialTypesQuery } from '../inventoryQueries';
import { printerQuery } from '../queries';
import {
  DirectoryTable,
  textOptionId,
  textOptions,
  useUrlState,
  type Column,
  type Option,
} from '../shared/DirectoryTable';
import { QueryBoundary } from '../shared/QueryBoundary';
import { useSpoolPermissions } from '../shared/useSpoolPermissions';
import { allSpoolsQuery, filamentMaterialsQuery } from '../spoolData';
import { PrintsSoFar, RegisterForm } from './RegisterForm';
import type { Into } from './registerSpool';
import { Loaded, ReadsRow, RowAlert, SpoolAmount } from './SpoolLevel';
import { spoolProblem } from './spoolProblem';
import { SpoolSide, type SpoolTab } from './SpoolSide';
import { mountedSlots, slotLabel, usePrinterSlots, type MountedSlot } from './usePrinterSlots';
import { waitingKey } from './useWaitingSpools';
import { Waiting } from './Waiting';

/** What is selected while a spool is registered that no printer reads. */
const NEW = 'new';
const FIRST = 4;
const SHOW: Option[] = [
  { id: 'mounted', label: 'Loaded in a printer' },
  { id: 'storage', label: 'In storage' },
  { id: 'low', label: 'Almost empty' },
  { id: 'other', label: 'Wrong filament in the printer' },
];
const countText = (count: number) => `${count} ${count === 1 ? 'spool' : 'spools'}`;
const nameOf = (spool: FilamentSpool) => `${spool.materialName} ${spool.displayId}`;
const ORDER = byColour(nameOf);
const ranOut = (spool: FilamentSpool) => spool.attention.some((item) => item.code === 'ran_out_during_run');

/** What the panel shows while no spool is chosen: those that need someone. */
function SpoolsTodo({
  spools,
  mounts,
  onPick,
}: {
  spools: readonly FilamentSpool[];
  mounts: Map<string, MountedSlot>;
  onPick: (id: string) => void;
}) {
  const [all, setAll] = useState<readonly string[]>([]);
  const left = (spool: FilamentSpool) => formatGrams(remainingOf(spool));
  const lists = [
    {
      title: 'Printer reads something else',
      spools: spools.filter((spool) => mounts.get(spool.id)?.reading),
      value: (spool: FilamentSpool) => spool.mountedOn?.machineName ?? '',
    },
    { title: 'Ran out during a print', spools: spools.filter(ranOut), value: left },
    {
      title: 'Almost empty',
      spools: spools
        .filter((spool) => !ranOut(spool) && spoolPercent(spool) < LOW_PERCENT)
        .sort((a, b) => remainingOf(a) - remainingOf(b)),
      value: left,
    },
  ].filter((list) => list.spools.length > 0);
  return (
    <DetailPanel className="inv-side inv-todo">
      <h2>{lists.length > 0 ? 'Needs a look' : 'Everything is fine'}</h2>
      {lists.map((list) => (
        <section key={list.title}>
          <h3>
            {list.title}
            <span>{list.spools.length}</span>
          </h3>
          <ul>
            {(all.includes(list.title) ? list.spools : list.spools.slice(0, FIRST)).map((spool) => (
              <li key={spool.id}>
                <button type="button" onClick={() => onPick(spool.id)}>
                  <span className="inv-dot">
                    <Swatch colors={colorsOf([spool])} label={spool.colorName} />
                  </span>
                  <span>{spool.materialName}</span>
                  <span>{list.value(spool)}</span>
                </button>
              </li>
            ))}
          </ul>
          {list.spools.length > FIRST && !all.includes(list.title) && (
            <button type="button" className="cds--link" onClick={() => setAll([...all, list.title])}>
              Show all {list.spools.length}
            </button>
          )}
        </section>
      ))}
    </DetailPanel>
  );
}

/** The slot that a tag was read in, unless a customer's own filament is mounted there: that stays where it is. */
function slotOf(tag: DetectedSpoolTag, profile: PrinterProfile, spools: readonly FilamentSpool[]): Into | undefined {
  const rows = slotRows(profile, null, spools);
  const row = rows.find((item) => item.id === tag.slotId);
  if (!row || (row.slot.assignmentId && !row.spool)) return undefined;
  const label = slotLabel({ name: tag.machineName, rows }, row);
  return { slotId: row.id, label, taken: Boolean(row.spool), spool: row.spool };
}

/** Keeps the slot of the moment it opened: taking the spool out meanwhile must not change where the new one goes. */
function RegisterThere({ into: at, ...props }: ComponentProps<typeof RegisterForm>) {
  const [into] = useState(at);
  return <RegisterForm {...props} into={into} />;
}

/** Registering beside the list. */
function RegisterSide({
  waiting: { tag, used },
  spools,
  onDone,
  onClose,
}: {
  waiting: WaitingSpool;
  spools: readonly FilamentSpool[];
  onDone: (id: string) => void;
  onClose: () => void;
}) {
  const allowed = useSpoolPermissions();
  const reported = tag ?? used;
  const mounts = Boolean(tag?.slotId && allowed.mount);
  const printer = useQuery({ ...printerQuery(tag?.machineId ?? ''), enabled: mounts, retry: false });
  return (
    <DetailPanel className="inv-side">
      <PanelHero
        color={reported?.colorHex ? `#${reported.colorHex}` : null}
        art={
          <MaterialArt
            kind="filament"
            name={reported?.materialType ?? ''}
            colors={reported?.colorHex ? [`#${reported.colorHex}`] : []}
            size={104}
          />
        }
        title={reported ? (reported.subBrand ?? reported.materialType ?? 'Unknown filament') : 'Register spool'}
        subtitle={
          tag
            ? detectedSlotText(tag)
            : used
              ? `Last used in ${used.machineName ?? 'a printer'}`
              : 'A spool without a tag, or one you scan'
        }
        onClose={onClose}
      />
      {used && <PrintsSoFar used={used} />}
      {mounts && printer.isPending ? (
        <SkeletonText paragraph lineCount={6} />
      ) : (
        <RegisterThere
          reported={reported}
          used={used}
          into={mounts && printer.data ? slotOf(tag!, printer.data, spools) : undefined}
          onDone={(spool) => onDone(spool.id)}
          onClose={onClose}
        />
      )}
    </DetailPanel>
  );
}

type TabProps = {
  /** What printers read and nobody registered. */
  waiting: readonly WaitingSpool[];
  /** Without it the person may not receive stock. */
  onReceive?: () => void;
};

function Spools({
  spools,
  materials,
  types,
  waiting,
  onReceive,
}: TabProps & { spools: FilamentSpool[]; materials: readonly Material[]; types: readonly MaterialType[] }) {
  const allowed = useSpoolPermissions();
  const [selected, select] = useSelectedRow();
  const [tab, setTab] = useState<SpoolTab>('history');
  const [dialog, setDialog] = useState<SpoolDialog | null>(null);
  const url = useUrlState('');
  const [show, typeIds, colours, makers, machineIds] = ['show', 'type', 'colour', 'manufacturer', 'printer'].map(
    url.list,
  );
  const printers = usePrinterSlots(spools);
  const mounts = mountedSlots(printers, spools);

  const current = spools.find((spool) => spool.id === selected);
  // Once the form is open it stays, also when the printer stops reading the spool or a refetch has it no more.
  const found = allowed.register ? waiting.find((item) => waitingKey(item) === selected) : undefined;
  const [kept, keep] = useState<{ key: string; waiting: WaitingSpool } | null>(null);
  if (found && kept?.key !== selected) keep({ key: selected!, waiting: found });
  const registering =
    selected === NEW && allowed.register ? {} : (found ?? (kept && kept.key === selected ? kept.waiting : undefined));
  const toggle = (id: string) => select(id === selected ? null : id);
  const close = () => select(null);

  const matches = (spool: FilamentSpool, id: string) =>
    id === 'mounted'
      ? spool.mounted
      : id === 'storage'
        ? !spool.mounted
        : id === 'other'
          ? Boolean(mounts.get(spool.id)?.reading)
          : spoolPercent(spool) < LOW_PERCENT;
  const rows = spools.filter(
    (spool) =>
      (typeIds.length === 0 || typeIds.includes(spool.materialTypeName)) &&
      (show.length === 0 || show.some((id) => matches(spool, id))) &&
      (colours.length === 0 || colours.includes(textOptionId(spool.colorName ?? ''))) &&
      (makers.length === 0 || makers.includes(textOptionId(spool.manufacturer ?? ''))) &&
      (machineIds.length === 0 || machineIds.includes(spool.mountedOn?.machineId ?? '')),
  );
  const typeOrder = new Map(types.map((type, index) => [type.name, index]));
  const rank = (name: string) => typeOrder.get(name) ?? typeOrder.size;
  const typeOptions = [...new Set(spools.map((spool) => spool.materialTypeName))]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((name) => ({ id: name, label: name }));
  const machineOptions = [
    ...new Map(
      spools.flatMap(({ mountedOn }): [string, string][] =>
        mountedOn ? [[mountedOn.machineId, mountedOn.machineName]] : [],
      ),
    ),
  ].map(([id, label]) => ({ id, label }));

  const columns: Column<FilamentSpool>[] = [
    {
      key: 'left',
      header: 'Left',
      className: 'inv-amount',
      sortValue: (spool) => remainingOf(spool),
      render: (spool) => {
        const reading = mounts.get(spool.id)?.reading;
        return (
          <>
            <SpoolAmount spool={spool} />
            {reading && <ReadsRow reading={reading} />}
          </>
        );
      },
    },
    {
      key: 'name',
      name: true,
      header: 'Name',
      className: 'inv-named',
      sortValue: nameOf,
      render: (spool) => (
        <span className="inv-double">
          <button
            type="button"
            className={`mj-link-button cds--link${spool.id === selected ? ' inv-row-selected' : ''}`}
            aria-current={spool.id === selected ? 'true' : undefined}
            onClick={() => toggle(spool.id)}
          >
            {spool.materialName}
          </button>
          <small>
            {spool.displayId}
            <span className="inv-tight">
              {spool.mountedOn ? (
                <Loaded inline mount={spool.mountedOn} at={mounts.get(spool.id)} />
              ) : (
                spool.storageLocation && ` · ${spool.storageLocation}`
              )}
            </span>
          </small>
        </span>
      ),
    },
    {
      key: 'where',
      header: 'Where',
      className: 'inv-roomier inv-where',
      sortValue: (spool) => mountText(spool.mountedOn) ?? spool.storageLocation ?? '',
      render: (spool) =>
        spool.mountedOn ? (
          <Loaded mount={spool.mountedOn} at={mounts.get(spool.id)} />
        ) : (
          <span className="inv-storage">{spool.storageLocation || '—'}</span>
        ),
    },
    {
      key: 'alert',
      header: 'Warning',
      hiddenHeader: true,
      className: 'inv-alert-col',
      render: (spool) => <RowAlert text={spoolProblem(spool, mounts.get(spool.id)?.reading)} />,
    },
  ];
  const head = (type: string) => {
    const mine = spools.filter((spool) => spool.materialTypeName === type);
    return (
      <TableCell colSpan={columns.length}>
        <div className="inv-head">
          <MaterialArt kind="filament" name={type} colors={[...new Set(colorsOf(mine))]} size={40} />
          <h2>{type}</h2>
          <span>
            {countText(mine.length)} · {formatGrams(mine.reduce((sum, spool) => sum + remainingOf(spool), 0))}
          </span>
        </div>
      </TableCell>
    );
  };

  return (
    <>
      <ListAndSide
        chosen={current !== undefined || registering !== undefined}
        label="Spool details"
        side={
          current ? (
            <SpoolSide
              key={current.id}
              spool={current}
              at={mounts.get(current.id)}
              tab={tab}
              onTab={setTab}
              onClose={close}
              onAction={setDialog}
            />
          ) : registering ? (
            <RegisterSide key={selected} waiting={registering} spools={spools} onDone={select} onClose={close} />
          ) : (
            <SpoolsTodo spools={spools} mounts={mounts} onPick={select} />
          )
        }
      >
        <Waiting
          waiting={waiting}
          materials={materials}
          types={types}
          selected={selected}
          onPick={allowed.register ? toggle : undefined}
        />
        <DirectoryTable
          id="spools"
          urlPrefix=""
          label="Spools"
          columns={columns}
          rows={rows}
          totalCount={spools.length}
          searchText={(spool) =>
            [
              spool.displayId,
              spool.materialDisplayId,
              spool.materialName,
              spool.materialTypeName,
              spool.manufacturer,
              spool.colorName,
              spool.notes,
              mountText(spool.mountedOn),
              spool.storageLocation,
              spool.acquisitionReference,
              ...spool.identifiers.map((item) => item.value),
            ]
              .filter(Boolean)
              .join(' ')
          }
          defaultSort={ORDER}
          pageSizes={[50, 100]}
          onRowClick={(spool) => toggle(spool.id)}
          groups={{ of: (spool) => spool.materialTypeName, head, rank: (spool) => rank(spool.materialTypeName) }}
          toolbarAction={
            allowed.register || onReceive ? (
              <>
                {allowed.register && (
                  <Button kind="ghost" renderIcon={Add} onClick={() => select(NEW)}>
                    Register spool
                  </Button>
                )}
                {onReceive && (
                  <Button renderIcon={Add} onClick={onReceive} data-guide="workshop-receive-stock">
                    Receive stock
                  </Button>
                )}
              </>
            ) : undefined
          }
          filterCategories={[
            { key: 'show', label: 'Show only', options: SHOW },
            { key: 'type', label: 'Material', options: typeOptions },
            { key: 'colour', label: 'Colour', options: textOptions(spools.map((spool) => spool.colorName)) },
            {
              key: 'manufacturer',
              label: 'Manufacturer',
              options: textOptions(spools.map((spool) => spool.manufacturer)),
            },
            ...(machineOptions.length > 0 ? [{ key: 'printer', label: 'Printer', options: machineOptions }] : []),
          ]}
          empty={{
            title: 'No spools yet',
            description: 'Receive filament on new spools or register a spool from loose stock to track what is left.',
            action: allowed.register ? (
              <Button kind="tertiary" onClick={() => select(NEW)}>
                Register spool
              </Button>
            ) : undefined,
          }}
        />
      </ListAndSide>
      {current && <SpoolDialogs spool={current} dialog={dialog} onClose={() => setDialog(null)} onGone={close} />}
    </>
  );
}

/** The active spools under a heading per material, how full each is, and everything about the chosen one beside them. */
export function SpoolsTab(props: TabProps) {
  const query = useQuery(allSpoolsQuery({ lifecycle: 'active' }));
  const materials = useQuery(filamentMaterialsQuery());
  const types = useQuery(materialTypesQuery());
  return (
    <QueryBoundary
      query={query}
      loading={<LoadingSkeleton kind="list-panel" label="Loading" />}
      errorMessage="Spools could not be loaded."
    >
      {(spools) => <Spools {...props} spools={spools} materials={materials.data ?? []} types={types.data ?? []} />}
    </QueryBoundary>
  );
}
