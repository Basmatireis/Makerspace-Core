import { Button, ClickableTile, Tag } from '@carbon/react';
import { Add, ArrowRight, WarningFilled } from '@carbon/icons-react';
import type { ReactNode } from 'react';
import type { TerminalStaffPrinter } from '../../../../api/generated/models';
import { attentionCount, needsHand, orderPrinters, shortSlotLabel, slotHex, stateTag } from './slots';
import { PrinterState } from './PrinterState';

/**
 * The printers side by side, one large tile each in a row that scrolls and snaps sideways (three fit at 1280 px, the
 * next one peeks in): state, one colour dot per slot, and how many slots need a hand. Those printers come first.
 */
export function PrinterTiles({
  printers,
  notice,
  onOpen,
  onNewSpool,
}: {
  printers: TerminalStaffPrinter[];
  notice?: ReactNode;
  onOpen: (printer: TerminalStaffPrinter) => void;
  onNewSpool: () => void;
}) {
  return (
    <div className="kiosk-staff-page kiosk-spools-printers">
      <div className="kiosk-staff-page__head">
        <h1 className="tablet-identify__title">Printers</h1>
        <Button kind="tertiary" size="lg" renderIcon={Add} onClick={onNewSpool}>
          New spool
        </Button>
      </div>
      {notice}
      {printers.length === 0 ? (
        <p className="tablet-home__lead">No printer with filament slots is set up.</p>
      ) : (
        <div className="kiosk-spools-printers__row">
          {orderPrinters(printers).map((printer) => {
            const count = attentionCount(printer);
            const state = stateTag[printer.state];
            return (
              <ClickableTile
                key={printer.id}
                className={count > 0 ? 'kiosk-spools-printer kiosk-spools-printer--attention' : 'kiosk-spools-printer'}
                onClick={() => onOpen(printer)}
              >
                <span className="kiosk-spools-printer__head">
                  <span className="kiosk-spools__name">{printer.name}</span>
                  <Tag type={state.type} size="md">
                    {state.label}
                  </Tag>
                </span>
                <span className="kiosk-spools-printer__state">
                  <PrinterState printer={printer} />
                </span>
                <span className="kiosk-spools-printer__slots" aria-label="Filament slots">
                  {printer.slots.map((slot) => {
                    const hex = slotHex(slot);
                    return (
                      <span
                        key={slot.id}
                        className={`kiosk-spools-printer__slot kiosk-spools-printer__slot--${slot.condition}`}
                      >
                        <span
                          className={
                            hex
                              ? 'kiosk-spools-printer__swatch'
                              : 'kiosk-spools-printer__swatch kiosk-spools-printer__swatch--empty'
                          }
                          style={hex ? { background: hex } : undefined}
                        >
                          {needsHand(slot) && <WarningFilled size={20} aria-hidden="true" />}
                        </span>
                        <span className="kiosk-spools-printer__slotlabel">{shortSlotLabel(slot)}</span>
                      </span>
                    );
                  })}
                </span>
                <span
                  className={
                    count > 0
                      ? 'kiosk-spools-printer__foot kiosk-spools-printer__foot--attention'
                      : 'kiosk-spools-printer__foot'
                  }
                >
                  {count > 0 ? `${count} ${count === 1 ? 'slot needs' : 'slots need'} a hand` : 'All slots fine'}
                  <ArrowRight size={20} aria-hidden="true" />
                </span>
              </ClickableTile>
            );
          })}
        </div>
      )}
    </div>
  );
}
