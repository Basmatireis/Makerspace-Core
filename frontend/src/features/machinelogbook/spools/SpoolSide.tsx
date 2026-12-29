import { useState } from 'react';
import { Button, OverflowMenuItem, Tab, TabList, TabPanel, TabPanels, Tabs } from '@carbon/react';
import { ArrowRight, Checkmark, Location, Scales, WarningAltFilled } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { updateFilamentSpool } from '../../../api/generated/filament-spools/filament-spools';
import type { FilamentSpool, UpdateFilamentSpoolRequest } from '../../../api/generated/models';
import { DetailPanel } from '../../../app/components/DetailPanel';
import { formatDate } from '../../../app/dateTime';
import { decimalNumber, decimalText } from '../../../app/decimalInput';
import type { Reading } from '../../machines/filamentModel';
import { formatGrams, toDecimal } from '../components/inventoryShared';
import type { SpoolDialog } from '../components/spoolActions';
import { initialOf, LOW_PERCENT, nfcTagOf, remainingOf, spoolPercent } from '../components/spoolShared';
import { History } from '../inventory/History';
import { MaterialArt } from '../inventory/MaterialArt';
import { PanelHero } from '../inventory/PanelHero';
import { PropertyLine } from '../inventory/PropertyLine';
import { inventorySelectionPath, machineLogbookPaths } from '../shared/paths';
import { useSpoolPermissions } from '../shared/useSpoolPermissions';
import { allSpoolTransactionsQuery, spoolErrorMessage, spoolUpdateBody, useRefreshInventory } from '../spoolData';
import { Compare } from './Compare';
import { useSlotSteps } from './SlotSteps';
import { MoveForm, RebookForm, RetireForm, WeighForm } from './SpoolForms';
import { Level, Loaded } from './SpoolLevel';
import { slotLabel, type MountedSlot } from './usePrinterSlots';

export type SpoolTab = 'history' | 'details';
const TABS: { id: SpoolTab; label: string }[] = [
  { id: 'history', label: 'History' },
  { id: 'details', label: 'Details' },
];

const READING_TITLE: Record<Reading['how'], string> = {
  spool: 'Wrong filament',
  tag: 'Wrong filament',
  none: 'Wrong filament',
  changed: 'Same tag, other filament',
  link: 'New tag in this slot',
  empty: 'Printer reports the slot empty',
};
const readingHelp = ({ how, own }: Reading, { displayId }: FilamentSpool) =>
  ({
    spool: `Prints are booked on ${own?.displayId}, the spool the printer reads.`,
    tag: `Nobody registered this tag. Prints are kept for the new spool, not booked on ${displayId}.`,
    none: `Without a tag Core cannot tell which spool it is. Prints are booked on ${displayId}.`,
    changed: 'The tag belongs to this spool. Prints are booked on it.',
    link: 'Material and colour fit, and this spool has no tag yet. With the tag Core recognises it in every printer.',
    empty: 'The spool is probably out of the printer already.',
  })[how];

/** The printer reads something else than what is mounted: both side by side, and the step that puts it right. */
function WrongFilament({ spool, at }: { spool: FilamentSpool; at: MountedSlot & { reading: Reading } }) {
  const steps = useSlotSteps();
  const { reading, printer, row } = at;
  return (
    <section className="inv-book inv-wrong">
      <h3>
        <WarningAltFilled aria-hidden="true" />
        {READING_TITLE[reading.how]}
      </h3>
      {reading.hex && (
        <Compare
          sides={[
            { caption: 'Mounted in Core', name: spool.materialName, hex: spool.colorHex },
            { caption: 'Printer reads', name: reading.name, hex: reading.hex },
          ]}
        />
      )}
      <p className="inv-quiet">{readingHelp(reading, spool)}</p>
      {steps.may(reading) && (
        <Button
          size="md"
          renderIcon={Checkmark}
          disabled={steps.pending}
          onClick={() => steps.run({ row, label: slotLabel(printer, row) }, reading)}
        >
          {reading.own ? `Mount ${reading.own.displayId} instead` : reading.step}
        </Button>
      )}
      {steps.dialog}
    </section>
  );
}

function SpoolDetails({ spool, onAddTag }: { spool: FilamentSpool; onAddTag: () => void }) {
  const { edit } = useSpoolPermissions();
  const refresh = useRefreshInventory();
  const save = (changes: (text: string) => Partial<UpdateFilamentSpoolRequest>) =>
    edit
      ? async (text: string) => {
          try {
            await updateFilamentSpool(spool.id, spoolUpdateBody(spool, changes(text)));
          } catch (error) {
            throw new Error(spoolErrorMessage(error), { cause: error });
          } finally {
            await refresh();
          }
        }
      : undefined;
  const empty = edit ? 'Add' : '—';
  const tag = nfcTagOf(spool);
  return (
    <div className="inv-lines">
      <Link className="inv-line" to={inventorySelectionPath('articles', spool.materialId)}>
        <span>Article</span>
        <b>{spool.materialName}</b>
        <ArrowRight aria-hidden="true" />
      </Link>
      <PropertyLine
        id="spool-location"
        label="Place in storage"
        value={spool.storageLocation ?? ''}
        empty={empty}
        validate={(text) => (text.length > 200 ? 'At most 200 characters' : null)}
        onSave={save((text) => ({ storageLocation: text || null }))}
      />
      <PropertyLine
        id="spool-tare"
        label="Empty spool"
        numeric
        value={decimalText(spool.tareWeightG)}
        suffix="g"
        empty={empty}
        validate={(text) => {
          const value = decimalNumber(text);
          return text && (value === null || value < 0) ? 'Enter a number, e.g. 250' : null;
        }}
        onSave={save((text) => ({ tareWeightG: text ? toDecimal(decimalNumber(text) ?? 0) : null }))}
      />
      {tag || !edit ? (
        <div className="inv-line inv-line--fixed">
          <span>Tag</span>
          <b className="inv-mono">{tag ?? '—'}</b>
        </div>
      ) : (
        <button type="button" className="inv-line" onClick={onAddTag}>
          <span>Tag</span>
          <em>Add</em>
        </button>
      )}
      <PropertyLine
        id="spool-notes"
        label="Note"
        value={spool.notes ?? ''}
        empty={empty}
        validate={(text) => (text.length > 2000 ? 'At most 2000 characters' : null)}
        onSave={save((text) => ({ notes: text || null }))}
      />
      <div className="inv-line inv-line--fixed">
        <span>In the inventory since</span>
        <b>{formatDate(spool.acquiredOn ?? spool.createdAt)}</b>
      </div>
    </div>
  );
}

type Act = 'weigh' | 'move' | 'retire' | 'rebook';
const ACT_TITLE: Record<Act, string> = {
  weigh: 'Weigh',
  move: 'Move',
  retire: 'What happened to it?',
  rebook: 'Rebook prints',
};

/** Everything about one spool, beside the list: what is left and where, what one can do, history and details. */
export function SpoolSide({
  spool,
  at,
  tab,
  onTab,
  onClose,
  onAction,
}: {
  spool: FilamentSpool;
  /** The slot it is mounted in, as far as it is known. */
  at?: MountedSlot;
  tab: SpoolTab;
  onTab: (tab: SpoolTab) => void;
  onClose: () => void;
  onAction: (dialog: SpoolDialog) => void;
}) {
  const allowed = useSpoolPermissions();
  const navigate = useNavigate();
  const history = useQuery(allSpoolTransactionsQuery(spool.id));
  const [act, setAct] = useState<Act | null>(null);
  const close = () => setAct(null);
  const percent = spoolPercent(spool);
  const ranOut = spool.attention.find((item) => item.code === 'ran_out_during_run');
  const low = percent < LOW_PERCENT;
  const reading = at?.reading;
  const actions = [
    allowed.move && { act: 'weigh' as const, label: 'Weigh', icon: Scales, first: !ranOut && !reading },
    allowed.mount && { act: 'move' as const, label: 'Move', icon: ArrowRight, first: false },
    allowed.move && { act: 'retire' as const, label: 'Used up', icon: Checkmark, first: Boolean(ranOut) },
  ].filter((item) => item !== false);
  return (
    <DetailPanel className="inv-side">
      <PanelHero
        color={spool.colorHex}
        art={
          <MaterialArt
            kind="filament"
            name={spool.materialTypeName}
            colors={spool.colorHex ? [spool.colorHex] : []}
            size={104}
          />
        }
        title={spool.materialName}
        subtitle={spool.displayId}
        onClose={onClose}
        menu={[
          <OverflowMenuItem
            key="open"
            itemText="Open spool page"
            onClick={() => void navigate(machineLogbookPaths.spool(spool.id))}
          />,
          allowed.edit && (
            <OverflowMenuItem key="identifier" itemText="Add identifier" onClick={() => onAction('identifier')} />
          ),
          allowed.edit && <OverflowMenuItem key="edit" itemText="Edit spool" onClick={() => onAction('edit')} />,
        ]}
      />
      <section className="inv-stock">
        <p>
          <b>{formatGrams(remainingOf(spool))}</b>
          {spool.mountedOn ? (
            <Loaded mount={spool.mountedOn} at={at} />
          ) : (
            <span>
              <Location aria-hidden="true" />
              {spool.storageLocation || 'No place'}
            </span>
          )}
        </p>
        <div className="inv-gauge">
          <Level hex={spool.colorHex} percent={percent} />
        </div>
        <p className="inv-note">
          {(ranOut || low) && <WarningAltFilled aria-hidden="true" />}
          {ranOut ? ranOut.message : low ? 'Almost empty' : `${percent} % left`}
          <span>
            {formatGrams(Math.max(0, initialOf(spool) - remainingOf(spool)))} of {formatGrams(initialOf(spool))} used
          </span>
        </p>
      </section>
      {at && reading && !act && <WrongFilament spool={spool} at={{ ...at, reading }} />}
      {act ? (
        <section className="inv-act">
          <h3>{ACT_TITLE[act]}</h3>
          {act === 'weigh' && <WeighForm spool={spool} onClose={close} />}
          {act === 'move' && <MoveForm spool={spool} onClose={close} />}
          {act === 'retire' && <RetireForm spool={spool} onClose={close} onRetired={onClose} />}
          {act === 'rebook' && <RebookForm spool={spool} onClose={close} />}
        </section>
      ) : (
        <>
          {actions.length > 0 && (
            <div className="inv-acts">
              {actions.map((item) => (
                <Button
                  key={item.act}
                  size="md"
                  kind={item.first ? 'primary' : 'tertiary'}
                  renderIcon={item.icon}
                  onClick={() => setAct(item.act)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          )}
          <Tabs
            selectedIndex={TABS.findIndex((item) => item.id === tab)}
            onChange={({ selectedIndex }) => onTab(TABS[selectedIndex].id)}
          >
            <TabList aria-label="Spool" fullWidth>
              {TABS.map((item) => (
                <Tab key={item.id}>{item.label}</Tab>
              ))}
            </TabList>
            <TabPanels>
              <TabPanel className="inv-tabbed">
                {tab === 'history' && (
                  <>
                    <History entries={history.data} failed={history.isError} unit="g" />
                    {allowed.rebook && history.data?.some((entry) => entry.kind === 'machine_run_consumption') && (
                      <button type="button" className="cds--link" onClick={() => setAct('rebook')}>
                        Rebook prints
                      </button>
                    )}
                  </>
                )}
              </TabPanel>
              <TabPanel className="inv-tabbed">
                {tab === 'details' && <SpoolDetails spool={spool} onAddTag={() => onAction('identifier')} />}
              </TabPanel>
            </TabPanels>
          </Tabs>
        </>
      )}
    </DetailPanel>
  );
}
