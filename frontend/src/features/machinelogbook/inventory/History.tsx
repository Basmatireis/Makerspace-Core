/* eslint-disable react-refresh/only-export-components -- how the amounts line up belongs to this list */
import { useState } from 'react';
import { Button, SkeletonText } from '@carbon/react';
import type { InventoryTransaction, MaterialUnit } from '../../../api/generated/models';
import { formatDate } from '../../../app/dateTime';
import { ledgerQuantityText, ledgerReferenceText, transactionKindLabel } from '../components/InventoryLedgerTable';

const FIRST = 6;

/** Green is what a count found or a purchase brought, red what a count missed; using stock is normal and stays plain. */
const toneOf = (entry: InventoryTransaction) => {
  const delta = Number(entry.quantityDelta);
  if (entry.kind === 'spool_transfer') return undefined;
  return delta > 0 ? 'is-in' : delta < 0 && entry.kind === 'adjustment' ? 'is-lost' : undefined;
};

const decimalsOf = (text: string) => /\.(\d+)/.exec(text)?.[1].length ?? 0;

/** The same amounts with the same number of decimals, so that they line up: "−800.00 g" above "−44.26 g". */
export const alignAmounts = (texts: readonly string[]) => {
  const most = Math.max(0, ...texts.map(decimalsOf));
  return texts.map((text) => {
    const missing = '0'.repeat(most - decimalsOf(text));
    return missing ? text.replace(/^[^ ]+/, (number) => `${number}${number.includes('.') ? '' : '.'}${missing}`) : text;
  });
};

/** What was booked on an article or a spool, newest first. */
export function History({
  entries,
  failed,
  unit,
  countLabel,
}: {
  entries: readonly InventoryTransaction[] | undefined;
  failed: boolean;
  unit: MaterialUnit;
  countLabel?: string | null;
}) {
  const [all, setAll] = useState(false);
  if (failed) return <p className="inv-quiet">The history could not be loaded.</p>;
  if (!entries) return <SkeletonText paragraph lineCount={4} />;
  if (entries.length === 0) return <p className="inv-quiet">Nothing booked yet.</p>;
  const sorted = [...entries].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const shown = all ? sorted : sorted.slice(0, FIRST);
  const amounts = alignAmounts(shown.map((entry) => ledgerQuantityText(entry, unit, countLabel)));
  return (
    <>
      <ul className="inv-log">
        {shown.map((entry, index) => (
          <li key={entry.id}>
            <span>{formatDate(entry.occurredAt)}</span>
            <span>
              {transactionKindLabel(entry)}
              {ledgerReferenceText(entry) && <small>{ledgerReferenceText(entry)}</small>}
            </span>
            <b className={toneOf(entry)}>{amounts[index]}</b>
          </li>
        ))}
      </ul>
      {sorted.length > shown.length && (
        <Button kind="ghost" size="sm" onClick={() => setAll(true)}>
          Show all {sorted.length}
        </Button>
      )}
    </>
  );
}
