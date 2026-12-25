import { useState, type ReactNode } from 'react';
import {
  Button,
  InlineLoading,
  Link as CarbonLink,
  OverflowMenu,
  OverflowMenuItem,
  RadioButton,
  RadioButtonGroup,
  Search,
} from '@carbon/react';
import { CheckmarkFilled, TagGroup, WarningAltFilled } from '@carbon/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { FilamentSpool, PrinterLiveStatusTray, PrinterProfile } from '../../api/generated/models';
import { addFilamentSpoolIdentifier } from '../../api/generated/filament-spools/filament-spools';
import { mountPrinterSpool, unmountPrinterSpool } from '../../api/generated/printing/printing';
import { useNotify } from '../../app/toasts';
import { useFilamentChangeToasts } from '../machinelogbook/components/filamentChanges';
import { ColorSwatch, formatGrams } from '../machinelogbook/components/inventoryShared';
import { SpoolDialogs } from '../machinelogbook/components/spoolActions';
import {
  LOW_PERCENT,
  nfcTagOf,
  remainingOf,
  spoolMatchesTag,
  spoolPercent,
  trayIdentifier,
} from '../machinelogbook/components/spoolShared';
import { liveStatusQuery } from '../machinelogbook/connectorQueries';
import { MountCustomerFilamentModal } from '../machinelogbook/dialogs/MountCustomerFilamentModal';
import { RegisterSlotSpoolModal } from '../machinelogbook/dialogs/RegisterSlotSpoolModal';
import { nozzleIndexLabel } from '../machinelogbook/printerSetup';
import { spoolsQuery } from '../machinelogbook/queries';
import { machineLogbookPaths } from '../machinelogbook/shared/paths';
import { useCan } from '../machinelogbook/shared/useCan';
import { useNow } from '../machinelogbook/shared/useNow';
import { allSpoolsQuery, spoolErrorMessage, useRefreshInventory } from '../machinelogbook/spoolData';
import {
  byFit,
  isLoaded,
  isTaken,
  mismatchOf,
  slotRows,
  trayColor,
  trayName,
  type Mismatch,
  type SlotRow,
} from './filamentModel';
import { MachineDialog } from './MachineDialogs';
import { connectorSilent, type MachineItem } from './machineModel';
import { Bar, GroupedTable } from './MachineParts';
import '../machinelogbook/styles/inventory.scss';

const REFRESH_MS = 5000;

/** What the printer reports right now; nothing while its connector is silent. */
export function useDetection(item: MachineItem) {
  const now = useNow();
  const connected = Boolean(item.connector);
  const live = useQuery({ ...liveStatusQuery(item.id), enabled: connected, refetchInterval: REFRESH_MS });
  const offline =
    connected && (item.connector?.runtimeState === 'disconnected' || connectorSilent(item.connector, now));
  return { connected, offline, detection: offline ? null : (live.data?.status ?? null) };
}

const FilamentName = ({ name, color, children }: { name: string; color?: string | null; children?: ReactNode }) => (
  <span className="mc-filament">
    <ColorSwatch hex={color} name={name} />
    <span className="mc-lines">
      <span>{name}</span>
      {children}
    </span>
  </span>
);

const TagLine = ({ tray }: { tray: PrinterLiveStatusTray }) => {
  const tag = trayIdentifier(tray)?.value;
  return (
    <span className="mc-help mc-tag" title={tag}>
      {tag ? (
        <>
          <TagGroup size={16} aria-label="Tag" />
          <span>{tag}</span>
        </>
      ) : (
        'No tag'
      )}
    </span>
  );
};

const Warning = ({ children }: { children: Mismatch }) => (
  <span className="mc-status mc-status--limited mc-status--small">
    <WarningAltFilled aria-hidden="true" />
    {children}
  </span>
);

const Remaining = ({ spool }: { spool: FilamentSpool }) => (
  <span className="mc-grams">
    {spoolPercent(spool) < LOW_PERCENT && <WarningAltFilled aria-label="Nearly empty" />}
    {formatGrams(remainingOf(spool))}
  </span>
);

/** What a slot holds when it is not a spool from stock. */
const customerName = ({ slot }: SlotRow) =>
  [slot.customerMaterialTypeName, slot.customerColorName].filter(Boolean).join(' ') || 'Own filament';

type Open = { row: SlotRow; what: 'mount' | 'register' | 'weigh' | 'customer' };

/**
 * What the printer reads next to what is mounted, slot by slot; whether both fit is only said where they do not.
 * `short` is the read-only list of the panel beside the machine list.
 */
export function Filament({ item, profile, short }: { item: MachineItem; profile: PrinterProfile; short?: boolean }) {
  const can = useCan();
  const notify = useNotify();
  const refresh = useRefreshInventory();
  const { connected, offline, detection } = useDetection(item);
  const [open, setOpen] = useState<Open | null>(null);
  const canAssign = can('printer_slots.assign');
  const canReadInventory = can('inventory.read');
  const canRegister = can('inventory.articles.manage') && canReadInventory;
  const canLink = can('filament_spools.manage');
  useFilamentChangeToasts(item.id, short ? null : detection, profile, notify);
  const mounted = useQuery({
    ...spoolsQuery({ mounted: true, pageSize: 100 }),
    enabled: canReadInventory && profile.slots.some((slot) => slot.spoolId),
    refetchInterval: REFRESH_MS * 2,
  });
  const rows = slotRows(profile, detection, mounted.data?.items ?? []);
  const hasTags = rows.some(({ tray }) => isLoaded(tray) && trayIdentifier(tray));
  const stored = useQuery({
    ...allSpoolsQuery({ consumable: true, mounted: false }),
    enabled: !short && canAssign && canReadInventory && (hasTags || open?.what === 'mount'),
  });

  const change = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; done: string; row: SlotRow }) => run(),
    onSuccess: (_, { done, row }) => {
      setOpen(null);
      notify({ kind: 'success', title: done, subtitle: `${item.name}, ${where(row)}` });
    },
    onError: (error) =>
      notify({
        kind: 'error',
        title: 'Not changed',
        subtitle: spoolErrorMessage(error, 'The slot may have changed. Check it and try again.'),
      }),
    onSettled: refresh,
  });
  const units = new Set(rows.map((row) => row.unit.id)).size;
  const where = (row: SlotRow) => (units > 1 ? `${row.unit.name}, ${row.slot.name}` : row.slot.name);
  const unmount = (row: SlotRow) =>
    change.mutate({
      row,
      done: row.slot.spoolDisplayId ? `${row.slot.spoolDisplayId} unmounted` : 'Unmounted',
      run: () => unmountPrinterSpool(row.slot.id),
    });
  const mount = (row: SlotRow, spool: FilamentSpool) =>
    change.mutate({
      row,
      done: `${spool.displayId} mounted`,
      run: async () => {
        if (isTaken(row.slot)) await unmountPrinterSpool(row.slot.id);
        return mountPrinterSpool(row.slot.id, { spoolId: spool.id });
      },
    });

  const mismatch = (row: SlotRow) => (row.spool ? mismatchOf(row.tray, row.spool) : null);
  /** A spool from storage whose tag the printer reads in this slot. */
  const known = (row: SlotRow) =>
    isLoaded(row.tray) ? stored.data?.find((spool) => spoolMatchesTag(spool, row.tray!)) : undefined;
  /** The printer reads a tag that no spool has. */
  const isNew = (row: SlotRow) =>
    isLoaded(row.tray) &&
    Boolean(trayIdentifier(row.tray)) &&
    !known(row) &&
    !(mounted.data?.items ?? []).some((spool) => spoolMatchesTag(spool, row.tray!));

  if (rows.length === 0) return <p className="mc-quiet mc-pad">No slots are set up yet.</p>;

  if (short) {
    return (
      <ul className="mc-slots">
        {rows.map((row) => {
          const { slot, spool, tray } = row;
          const differs = mismatch(row);
          return (
            <li key={row.id}>
              <span className="mc-quiet">{where(row)}</span>
              {isTaken(slot) ? (
                <FilamentName
                  name={spool?.materialName ?? slot.spoolDisplayId ?? customerName(row)}
                  color={spool?.colorHex}
                >
                  {differs && <Warning>{differs}</Warning>}
                </FilamentName>
              ) : isLoaded(tray) ? (
                <FilamentName name={trayName(tray)} color={trayColor(tray)}>
                  <span className="mc-help">Not mounted</span>
                </FilamentName>
              ) : (
                <span className="mc-quiet">Empty</span>
              )}
              {spool && <Remaining spool={spool} />}
            </li>
          );
        })}
      </ul>
    );
  }

  /** One button for what comes next in this slot; everything else is in its menu. */
  const mainAction = (row: SlotRow) => {
    const { slot } = row;
    const button = (text: string, onClick: () => void) => (
      <Button
        kind="ghost"
        size="sm"
        disabled={change.isPending}
        aria-label={`${text}: ${where(row)}`}
        onClick={onClick}
      >
        {text}
      </Button>
    );
    if (isTaken(slot)) return canAssign ? button('Unmount', () => unmount(row)) : null;
    if (isNew(row) && canRegister) return button('Register', () => setOpen({ row, what: 'register' }));
    return canAssign && canReadInventory && slot.status === 'available'
      ? button('Mount', () => setOpen({ row, what: 'mount' }))
      : null;
  };
  const moreActions = (row: SlotRow) => {
    const { slot, spool } = row;
    const free = !isTaken(slot);
    const mayMount = canAssign && canReadInventory && slot.status === 'available';
    const detected = known(row);
    const fresh = isNew(row);
    const actions: [boolean, string, () => void][] = [
      [mayMount && Boolean(detected), `Use ${detected?.displayId}`, () => mount(row, detected!)],
      [
        mayMount && (!free || (fresh && canRegister)),
        free ? 'Mount from storage' : 'Change spool',
        () => setOpen({ row, what: 'mount' }),
      ],
      [
        canLink && Boolean(spool) && fresh && !nfcTagOf(spool!),
        'Link the tag to this spool',
        () =>
          change.mutate({
            row,
            done: `Tag linked to ${spool!.displayId}`,
            run: () => addFilamentSpoolIdentifier(spool!.id, trayIdentifier(row.tray)!),
          }),
      ],
      [canLink && can('inventory.correct') && Boolean(spool), 'Weigh', () => setOpen({ row, what: 'weigh' })],
      [canAssign && free && slot.status === 'available', 'Customer filament', () => setOpen({ row, what: 'customer' })],
    ];
    const offered = actions.filter(([fits]) => fits);
    return offered.length ? (
      <OverflowMenu size="sm" flipped aria-label={`More for ${where(row)}`} iconDescription={`More for ${where(row)}`}>
        {offered.map(([, text, onClick]) => (
          <OverflowMenuItem key={text} itemText={text} onClick={onClick} />
        ))}
      </OverflowMenu>
    ) : null;
  };

  const groups =
    units > 1
      ? [...new Set(rows.map((row) => row.unit))].map((unit) => ({
          title:
            profile.nozzleCount > 1
              ? `${unit.name}, ${nozzleIndexLabel(unit.nozzleIndex, profile.nozzleCount).toLowerCase()}`
              : unit.name,
          rows: rows.filter((row) => row.unit.id === unit.id),
        }))
      : [{ rows }];
  return (
    <>
      <GroupedTable<SlotRow>
        size="lg"
        label="Filament"
        groups={groups}
        columns={[
          {
            header: 'Slot',
            className: 'mc-c-slot',
            cell: ({ slot }) => (
              <span className="mc-lines">
                <span>{slot.name}</span>
                {slot.status !== 'available' && <span className="mc-help">Unavailable</span>}
              </span>
            ),
          },
          {
            header: 'Printer reads',
            className: 'mc-c-seen',
            cell: ({ tray }) =>
              isLoaded(tray) ? (
                <FilamentName name={trayName(tray)} color={trayColor(tray)}>
                  <TagLine tray={tray} />
                </FilamentName>
              ) : (
                <span className="mc-quiet">
                  {!connected ? 'Not connected' : offline ? 'Offline' : tray ? 'Empty' : 'Not reported'}
                </span>
              ),
          },
          {
            header: 'Mounted spool',
            cell: (row) => {
              const { slot, spool, tray } = row;
              const differs = mismatch(row);
              if (slot.spoolId) {
                return (
                  <FilamentName name={spool?.materialName ?? 'Spool'} color={spool?.colorHex}>
                    <span className="mc-spoolline">
                      <CarbonLink as={Link} size="sm" to={machineLogbookPaths.spool(slot.spoolId)}>
                        {spool?.displayId ?? slot.spoolDisplayId ?? 'Open spool'}
                      </CarbonLink>
                      {differs && <Warning>{differs}</Warning>}
                    </span>
                  </FilamentName>
                );
              }
              if (isTaken(slot)) {
                return (
                  <FilamentName name={customerName(row)}>
                    <span className="mc-help">Customer filament, not from stock</span>
                  </FilamentName>
                );
              }
              return (
                <span className="mc-lines">
                  <span className="mc-quiet">None</span>
                  {isLoaded(tray) && (
                    <span className="mc-help mc-only-narrow">
                      Printer reads {trayName(tray)}
                      {isNew(row) && ', new tag'}
                    </span>
                  )}
                </span>
              );
            },
          },
          {
            header: 'Remaining',
            className: 'mc-c-left',
            cell: ({ spool }) =>
              spool && (
                <span className="mc-left">
                  <Remaining spool={spool} />
                  <Bar percent={spoolPercent(spool)} label={`${spool.displayId}, remaining`} />
                </span>
              ),
          },
          {
            header: 'Actions',
            hiddenHeader: true,
            className: 'mc-c-slotact',
            cell: (row) => (
              <span className="mc-slotact">
                {mainAction(row)}
                {moreActions(row)}
              </span>
            ),
          },
        ]}
      />
      {open?.what === 'mount' && (
        <MountDialog
          label={`${item.name}, ${where(open.row)}`}
          row={open.row}
          spools={stored.data}
          failed={stored.isError}
          pending={change.isPending}
          onMount={(spool) => mount(open.row, spool)}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.what === 'register' && open.row.tray && (
        <RegisterSlotSpoolModal
          machineName={item.name}
          slot={open.row.slot}
          tray={open.row.tray}
          canMount={canAssign && open.row.slot.status === 'available'}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.what === 'weigh' && open.row.spool && (
        <SpoolDialogs spool={open.row.spool} dialog="weigh" onClose={() => setOpen(null)} />
      )}
      {open?.what === 'customer' && (
        <MountCustomerFilamentModal
          slot={open.row.slot}
          unitName={open.row.unit.name}
          onClose={() => setOpen(null)}
          onMounted={() => {
            notify({
              kind: 'success',
              title: 'Customer filament mounted',
              subtitle: `${item.name}, ${where(open.row)}`,
            });
            setOpen(null);
            void refresh();
          }}
        />
      )}
    </>
  );
}

const SPOOLS_SHOWN = 30;

/** The spools in storage, those that fit what the printer reads first. Every row says whether it fits. */
function MountDialog({
  label,
  row,
  spools,
  failed,
  pending,
  onMount,
  onClose,
}: {
  label: string;
  row: SlotRow;
  /** Absent while loading. */
  spools: FilamentSpool[] | undefined;
  failed: boolean;
  pending: boolean;
  onMount: (spool: FilamentSpool) => void;
  onClose: () => void;
}) {
  const tray = isLoaded(row.tray) ? row.tray : null;
  const [picked, setPicked] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const all = spools ?? [];
  // The spool the printer reads is chosen to begin with.
  const choice = picked ?? (tray ? all.find((spool) => spoolMatchesTag(spool, tray))?.id : undefined) ?? '';
  const found = all
    .filter((spool) =>
      [
        spool.displayId,
        spool.materialName,
        spool.colorName,
        spool.storageLocation,
        ...spool.identifiers.map((identifier) => identifier.value),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    )
    .sort(byFit(tray));
  return (
    <MachineDialog
      heading={isTaken(row.slot) ? 'Change spool' : 'Mount spool'}
      label={label}
      primary="Mount"
      disabled={!all.some((spool) => spool.id === choice)}
      pending={pending}
      error={null}
      onClose={onClose}
      onSubmit={() => onMount(all.find((spool) => spool.id === choice)!)}
    >
      {tray && (
        <div className="mc-reads">
          <span className="mc-quiet">Printer reads</span>
          <FilamentName name={trayName(tray)} color={trayColor(tray)}>
            <TagLine tray={tray} />
          </FilamentName>
        </div>
      )}
      <Search
        size="lg"
        labelText="Search spools"
        placeholder="Number, material, colour or tag"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {!spools && !failed && <InlineLoading description="Loading spools" />}
      {failed && <p className="mc-quiet">The spools could not be loaded. Close the dialog and try again.</p>}
      {spools && found.length === 0 && (
        <p className="mc-quiet">{all.length ? 'Nothing found.' : 'Every spool is already mounted.'}</p>
      )}
      {found.length > 0 && (
        <RadioButtonGroup
          className="mc-shelf"
          legendText="In storage"
          name="mc-spool"
          orientation="vertical"
          valueSelected={choice}
          onChange={(value) => setPicked(String(value))}
        >
          {found.slice(0, SPOOLS_SHOWN).map((spool) => {
            const differs = tray && mismatchOf(tray, spool);
            return (
              <RadioButton
                key={spool.id}
                id={`mc-spool-${spool.id}`}
                value={spool.id}
                labelText={
                  <span className="mc-shelf__row">
                    <FilamentName name={spool.materialName} color={spool.colorHex}>
                      <span className="mc-help">
                        {[spool.displayId, spool.storageLocation, formatGrams(remainingOf(spool))]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    </FilamentName>
                    {differs ? (
                      <Warning>{differs}</Warning>
                    ) : (
                      tray && (
                        <span className="mc-status mc-status--free mc-status--small">
                          <CheckmarkFilled aria-hidden="true" />
                          Matches
                        </span>
                      )
                    )}
                  </span>
                }
              />
            );
          })}
        </RadioButtonGroup>
      )}
      {found.length > SPOOLS_SHOWN && (
        <p className="mc-quiet">{found.length - SPOOLS_SHOWN} more. Search to find them.</p>
      )}
    </MachineDialog>
  );
}
