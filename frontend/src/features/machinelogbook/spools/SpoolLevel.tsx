import type { CSSProperties, ReactNode } from 'react';
import { WarningAltFilled } from '@carbon/icons-react';
import type { FilamentSpool } from '../../../api/generated/models';
import { readingText, type Reading, type SlotRow } from '../../machines/filamentModel';
import { LOW_PERCENT, remainingOf, spoolPercent } from '../components/spoolShared';
import { inkOn, toneOf } from '../inventory/colour';
import { Figure } from '../inventory/Figure';
import type { MountedSlot } from './usePrinterSlots';
import './levels.scss';

const GRAMS = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
/** Below this share the end of the colour runs through the number, so its mark leaves the middle free. */
const SHORT = 15;

/**
 * What is left, in the colour of the filament: across the whole row in a list, as a bar in a panel. `children` are
 * written on the colour and cut off where the colour ends.
 */
export function Level({ hex, percent, children }: { hex?: string | null; percent: number; children?: ReactNode }) {
  const style = {
    ...(hex && { '--inv-c': hex, '--inv-ink': inkOn(hex) }),
    '--inv-share': `${Math.min(100, percent)}%`,
  } as CSSProperties;
  const className = ['inv-level', hex && toneOf(hex), percent < SHORT && 'is-short', percent >= 100 && 'is-full']
    .filter(Boolean)
    .join(' ');
  return (
    <span className={className} style={style} aria-hidden="true">
      {children}
    </span>
  );
}

/**
 * What is left of a spool, on its colour. The number is written twice at the same place, on the page and on the colour,
 * so that it can be read on both.
 */
export function SpoolAmount({ spool }: { spool: FilamentSpool }) {
  const amount = (
    <span className="inv-left">
      <Figure text={GRAMS.format(remainingOf(spool))} digits={5}>
        {' '}
        g
      </Figure>
      <small>{spoolPercent(spool)} %</small>
    </span>
  );
  return (
    <>
      {amount}
      <Level hex={spool.colorHex} percent={spoolPercent(spool)}>
        {amount}
      </Level>
    </>
  );
}

/** Below the mounted spool, as a lower row of its own: the filament that the printer reads instead. */
export function ReadsRow({ reading, children }: { reading: Reading; children?: ReactNode }) {
  const percent = reading.tray.empty ? undefined : (reading.tray.remainPercent ?? undefined);
  const left = (
    <span className="inv-left">
      <span>{percent !== undefined && `${percent} %`}</span>
    </span>
  );
  return (
    <span className="inv-reads">
      {left}
      {reading.hex && (
        <Level hex={reading.hex} percent={percent ?? 100}>
          {left}
        </Level>
      )}
      <span className="inv-reads__name">
        <span>{reading.lead}</span>
        <b>{reading.name}</b>
        {reading.tail && <span>{reading.tail}</span>}
      </span>
      {children}
    </span>
  );
}

/** One bar per slot of a unit, the one that is meant lit up; an empty slot only has an outline. */
export function SlotBars({ rows, row, label }: { rows: readonly SlotRow[]; row: SlotRow; label?: string }) {
  const filled = Boolean(row.slot.assignmentId || row.slot.spoolId || (row.tray && !row.tray.empty));
  return (
    <span className="inv-slots" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      {rows
        .filter((item) => item.unit.id === row.unit.id)
        .map((item) => (
          <i key={item.id} className={item.id !== row.id ? undefined : filled ? 'is-on' : 'is-here'} />
        ))}
    </span>
  );
}

/** Why a spool needs a look, or nothing. */
export function spoolProblem(spool: FilamentSpool, reading?: Reading | null): string | null {
  if (reading) return readingText(reading);
  const ranOut = spool.attention.find((item) => item.code === 'ran_out_during_run');
  if (ranOut) return ranOut.message;
  return spoolPercent(spool) < LOW_PERCENT ? 'Almost empty' : null;
}

/** The warning sign at the end of a row. */
export function RowAlert({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <span className="inv-alert" title={text}>
      <WarningAltFilled size={20} aria-label={text} />
    </span>
  );
}

/** A spool in a printer: the slots of its unit with its own lit up, and which printer and slot that is. */
export function Loaded({
  mount,
  at,
  inline,
}: {
  mount: NonNullable<FilamentSpool['mountedOn']>;
  /** The slots around it, when the printer could be read. */
  at?: MountedSlot;
  /** In one line, for tight places. */
  inline?: boolean;
}) {
  const place = [mount.inputUnitName, mount.slotName].filter(Boolean).join(' · ');
  return (
    <span className={`inv-in${inline ? ' inv-in--inline' : ''}`} title={`Loaded in ${mount.machineName}, ${place}`}>
      {at && <SlotBars rows={at.printer.rows} row={at.row} />}
      <span>
        <span className="cds--visually-hidden">Loaded in </span>
        <b>{mount.machineName}</b> <small>{place}</small>
      </span>
    </span>
  );
}
