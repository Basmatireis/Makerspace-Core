import { Button, Tag, Tile } from '@carbon/react';
import { Add, ArrowLeft } from '@carbon/icons-react';
import type { ReactNode } from 'react';
import type { TerminalStaffPrinter, TerminalStaffPrinterSlot } from '../../../../api/generated/models';
import { PrinterState } from './PrinterState';
import { SlotCard } from './SlotCard';
import { stateTag } from './slots';
import type { SpoolPrefill } from './NewSpool';

/**
 * One printer across the full width: a status box of constant height (name and state tag, the state beside them) and
 * all its slot cards in one row.
 */
export function PrinterDetail({
  printer,
  notice,
  onBack,
  onMount,
  onNewSpool,
}: {
  printer: TerminalStaffPrinter;
  notice?: ReactNode;
  onBack: () => void;
  onMount: (slot: TerminalStaffPrinterSlot) => void;
  onNewSpool: (prefill: SpoolPrefill) => void;
}) {
  const state = stateTag[printer.state];
  return (
    <section className="kiosk-staff-page kiosk-spools-detail" aria-label={printer.name}>
      <div className="kiosk-staff-page__head">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={onBack}>
          All printers
        </Button>
        <Button kind="tertiary" size="lg" renderIcon={Add} onClick={() => onNewSpool({})}>
          New spool
        </Button>
      </div>
      {notice}
      <Tile className="kiosk-spools-detail__status">
        <div className="kiosk-spools-detail__head">
          <h1 className="kiosk-spools__name">{printer.name}</h1>
          <Tag type={state.type} size="md">
            {state.label}
          </Tag>
        </div>
        <div className="kiosk-spools-detail__statusbody">
          <PrinterState printer={printer} long />
        </div>
      </Tile>
      <div className="kiosk-spools-detail__slots">
        {printer.slots.map((slot) => (
          <SlotCard
            key={slot.id}
            slot={slot}
            onMount={() => onMount(slot)}
            onNewSpool={() =>
              onNewSpool({
                slotId: slot.id,
                materialType: slot.report?.materialType ?? null,
                replace: slot.condition === 'mismatch',
              })
            }
          />
        ))}
      </div>
    </section>
  );
}
