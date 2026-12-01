import { Button, ProgressBar, Tag, Tile } from '@carbon/react';
import { Add, Checkmark, InformationFilled, Renew, TagGroup, WarningFilled } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  keepTerminalStaffSlotSpool,
  mountTerminalStaffSpool,
  unmountTerminalStaffSlot,
} from '../../../../api/generated/kiosk-staff/kiosk-staff';
import type {
  TerminalStaffPrinterSlot,
  TerminalStaffSlotSpool,
  TerminalStaffTrayReport,
} from '../../../../api/generated/models';
import { kioskSpoolErrorText } from '../errors';
import { kioskStaffKeys } from '../queries';
import { describeReport, describeSpool, slotLabel } from './slots';

/** The strip under a slot's colour band that says the slot needs a hand, in the colour of how urgent it is. */
function SlotAlert({ kind, text }: { kind: 'error' | 'warning' | 'info'; text: string }) {
  const Icon = kind === 'info' ? InformationFilled : WarningFilled;
  return (
    <p className={`kiosk-spools-slot__alert kiosk-spools-slot__alert--${kind}`} role="status">
      <Icon size={16} aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}

type SlotAction =
  { kind: 'unmount' } | { kind: 'mount'; spoolId: string; replace: boolean } | { kind: 'keep'; reportKey: string };

function useSlotAction(slotId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: kioskStaffKeys.all,
    mutationFn: (action: SlotAction) => {
      switch (action.kind) {
        case 'unmount':
          return unmountTerminalStaffSlot(slotId);
        case 'mount':
          return mountTerminalStaffSpool(slotId, { spoolId: action.spoolId, replace: action.replace });
        default:
          return keepTerminalStaffSlotSpool(slotId, { reportKey: action.reportKey });
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: kioskStaffKeys.printers() }),
  });
}

/**
 * One filament slot, reduced to what a supervisor needs at a glance: the colour (band and name), material and brand,
 * how much is left, and the actions that fit in one row that never wraps or changes height.
 */
export function SlotCard({
  slot,
  onMount,
  onNewSpool,
}: {
  slot: TerminalStaffPrinterSlot;
  onMount: () => void;
  onNewSpool: () => void;
}) {
  const action = useSlotAction(slot.id);
  const [confirm, setConfirm] = useState(false);
  const report = slot.report;
  if (slot.condition === 'mismatch' && slot.spool && report) {
    return (
      <MismatchCard
        slot={slot}
        spool={slot.spool}
        report={report}
        action={action}
        onMount={onMount}
        onNewSpool={onNewSpool}
      />
    );
  }
  const detected = !slot.spool && !slot.ownFilament ? report : null;
  const shown = slot.spool ? describeSpool(slot.spool) : detected ? describeReport(detected) : null;
  const spoolLeft = slot.spool ?? detected?.spool ?? null;
  const left = spoolLeft ? Number(spoolLeft.remainingG) : null;
  const initial = spoolLeft ? Math.max(Number(spoolLeft.initialG), left ?? 0) : 0;
  const cardClass = ['kiosk-spools-slot'];
  if (detected) cardClass.push(detected.tagged ? 'kiosk-spools-slot--info' : 'kiosk-spools-slot--warning');

  return (
    <Tile className={cardClass.join(' ')}>
      <span
        className={shown?.hex ? 'kiosk-spools-slot__band' : 'kiosk-spools-slot__band kiosk-spools-slot__band--empty'}
        style={shown?.hex ? { background: shown.hex } : undefined}
        aria-hidden="true"
      />
      {detected?.tagged && <SlotAlert kind="info" text={detected.spool ? 'Detected spool' : 'New tag'} />}
      {detected && !detected.tagged && <SlotAlert kind="warning" text="No tag" />}
      <div className="kiosk-spools-slot__eyebrow">
        <span>{slotLabel(slot)}</span>
        {slot.spool && <span className="kiosk-spools-slot__id">{slot.spool.displayId}</span>}
        {!slot.spool && detected?.spool && <span className="kiosk-spools-slot__id">{detected.spool.displayId}</span>}
        {slot.ownFilament && (
          <Tag type="teal" size="sm">
            Own filament
          </Tag>
        )}
      </div>
      {slot.ownFilament ? (
        <div className="kiosk-spools-slot__body">
          <p className="kiosk-spools-slot__title">{slot.ownFilament.label ?? slot.ownFilament.materialTypeName}</p>
          <p className="kiosk-spools-slot__detail">
            {[slot.ownFilament.label ? slot.ownFilament.materialTypeName : null, 'recipient’s own, not from stock']
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      ) : shown ? (
        <div className="kiosk-spools-slot__body">
          <p className="kiosk-spools-slot__title">{shown.colour}</p>
          <p className="kiosk-spools-slot__detail">{shown.detail}</p>
          {left !== null && (
            <div className="kiosk-spools-slot__left">
              <span className="kiosk-spools-slot__grams">{Math.round(left)} g</span>
              <ProgressBar label="Left" hideLabel value={Math.min(left, initial)} max={initial || 1} size="small" />
            </div>
          )}
        </div>
      ) : (
        <div className="kiosk-spools-slot__body">
          <p className="kiosk-spools-slot__title kiosk-spools-slot__title--empty">Empty</p>
        </div>
      )}
      <div className="kiosk-spools-slot__actions">
        {(slot.spool || slot.ownFilament) &&
          (confirm ? (
            <>
              <Button
                kind="danger"
                size="lg"
                disabled={action.isPending}
                onClick={() => action.mutate({ kind: 'unmount' }, { onSuccess: () => setConfirm(false) })}
              >
                Unmount
              </Button>
              <Button kind="ghost" size="lg" onClick={() => setConfirm(false)}>
                Keep
              </Button>
            </>
          ) : (
            <Button kind="tertiary" size="lg" renderIcon={Renew} onClick={() => setConfirm(true)}>
              Unmount
            </Button>
          ))}
        {detected?.tagged && detected.spool && (
          <Button
            size="lg"
            renderIcon={Checkmark}
            disabled={action.isPending}
            onClick={() =>
              detected.spool && action.mutate({ kind: 'mount', spoolId: detected.spool.id, replace: true })
            }
          >
            Mount
          </Button>
        )}
        {detected?.tagged && !detected.spool && (
          <Button size="lg" renderIcon={TagGroup} onClick={onNewSpool}>
            Create spool
          </Button>
        )}
        {detected && !detected.tagged && (
          <>
            <Button size="lg" onClick={onMount}>
              Mount
            </Button>
            <Button kind="tertiary" size="lg" onClick={onNewSpool}>
              New spool
            </Button>
          </>
        )}
        {!slot.spool && !slot.ownFilament && !detected && (
          <Button size="lg" renderIcon={Add} onClick={onMount}>
            Mount spool
          </Button>
        )}
      </div>
      {action.isError && <span className="kiosk-staff-error">{kioskSpoolErrorText(action.error)}</span>}
    </Tile>
  );
}

/**
 * The printer reports another spool than the one mounted in Core: both sides with their colour, what they say and the
 * button that makes that side the truth.
 */
function MismatchCard({
  slot,
  spool,
  report,
  action,
  onMount,
  onNewSpool,
}: {
  slot: TerminalStaffPrinterSlot;
  spool: TerminalStaffSlotSpool;
  report: TerminalStaffTrayReport;
  action: ReturnType<typeof useSlotAction>;
  onMount: () => void;
  onNewSpool: () => void;
}) {
  const system = describeSpool(spool);
  const printer = describeReport(report);
  return (
    <Tile className="kiosk-spools-slot kiosk-spools-slot--mismatch">
      <span className="kiosk-spools-slot__band kiosk-spools-slot__band--split" aria-hidden="true">
        <span style={{ background: system.hex }} />
        <span style={{ background: printer.hex }} />
      </span>
      <SlotAlert kind="error" text="Mismatch" />
      <div className="kiosk-spools-slot__eyebrow">
        <span>{slotLabel(slot)}</span>
      </div>
      <div className="kiosk-spools-slot__compare">
        <section className="kiosk-spools-slot__side" aria-label="In the system">
          <p className="kiosk-spools-slot__sidelabel">
            <span className="kiosk-spools-slot__dot" style={{ background: system.hex }} aria-hidden="true" />
            In the system
          </p>
          <p className="kiosk-spools-slot__sidetext">{[system.colour, system.detail].filter(Boolean).join(' · ')}</p>
          <p className="kiosk-spools-slot__sub">{spool.displayId}</p>
          <Button
            kind="tertiary"
            size="lg"
            disabled={action.isPending}
            onClick={() => action.mutate({ kind: 'keep', reportKey: report.key })}
          >
            Keep
          </Button>
        </section>
        <section className="kiosk-spools-slot__side" aria-label="Printer reports">
          <p className="kiosk-spools-slot__sidelabel">
            <span className="kiosk-spools-slot__dot" style={{ background: printer.hex }} aria-hidden="true" />
            Printer reports
          </p>
          <p className="kiosk-spools-slot__sidetext">
            {[printer.colour, report.spool ? printer.detail : report.materialType].filter(Boolean).join(' · ')}
          </p>
          <p className="kiosk-spools-slot__sub">
            {report.spool ? report.spool.displayId : report.tagged ? 'unknown tag' : 'no tag, set on the printer'}
          </p>
          {report.spool ? (
            <Button
              size="lg"
              disabled={action.isPending}
              onClick={() => report.spool && action.mutate({ kind: 'mount', spoolId: report.spool.id, replace: true })}
            >
              Use this
            </Button>
          ) : report.tagged ? (
            <Button size="lg" onClick={onNewSpool}>
              Create spool
            </Button>
          ) : (
            <Button size="lg" onClick={onMount}>
              Mount other
            </Button>
          )}
        </section>
      </div>
      {action.isError && <span className="kiosk-staff-error">{kioskSpoolErrorText(action.error)}</span>}
    </Tile>
  );
}
