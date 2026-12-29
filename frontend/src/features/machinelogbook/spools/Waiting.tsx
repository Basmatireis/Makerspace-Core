import { ArrowRight, WarningAltFilled } from '@carbon/icons-react';
import type { Material, MaterialType } from '../../../api/generated/models';
import { formatGrams } from '../components/inventoryShared';
import { detectedSlotText, suggestArticle, type WaitingSpool } from '../detectedSpools';
import { toneOf } from '../inventory/colour';
import { suggestedName } from './NewFilamentFields';
import { waitingKey } from './useWaitingSpools';

/** Spools that are not part of the inventory yet stand in a block of their own above the list, until somebody decides. */
export function Waiting({
  waiting,
  materials,
  types,
  selected,
  onPick,
}: {
  waiting: readonly WaitingSpool[];
  materials: readonly Material[];
  types: readonly MaterialType[];
  selected: string | null;
  /** Without it the block only shows what is there. */
  onPick?: (key: string) => void;
}) {
  if (waiting.length === 0) return null;
  const open = waiting.reduce((sum, { used }) => sum + Number(used?.usedG ?? 0), 0);
  return (
    <section className="inv-new" aria-labelledby="inv-new-title">
      <header>
        <WarningAltFilled size={20} aria-hidden="true" />
        <h2 id="inv-new-title">Not registered yet</h2>
        <p>
          Recognised by a printer, not part of the inventory.
          {open > 0 && ` ${formatGrams(open)} are waiting to be booked.`}
        </p>
      </header>
      <ul>
        {waiting.map((item) => {
          const key = waitingKey(item);
          const { tag, used } = item;
          const read = (tag ?? used)!;
          const suggestion = suggestArticle(read, materials, types);
          const grams = Number(used?.usedG ?? 0);
          const row = (
            <>
              <span className="inv-field" aria-hidden="true">
                <i
                  className={suggestion.colorHex ? toneOf(suggestion.colorHex) : undefined}
                  style={{ background: suggestion.colorHex ?? undefined }}
                />
              </span>
              <span className="inv-double">
                {read.subBrand ?? read.materialType ?? 'Unknown filament'}
                <small>{tag ? detectedSlotText(tag) : `Last in ${used?.machineName ?? 'a printer'}`}</small>
              </span>
              <span className="inv-double inv-new__guess">
                {suggestion.article?.name ??
                  ([suggestedName(suggestion), suggestion.colorName].filter(Boolean).join(' ') || 'New article')}
                <small>
                  {!suggestion.article
                    ? 'New article'
                    : suggestion.match === 'same'
                      ? 'Fits the reported colour'
                      : 'Closest colour we have'}
                </small>
              </span>
              <span className="inv-double inv-double--end">
                {grams > 0 ? formatGrams(grams) : '—'}
                <small>{grams > 0 ? 'used, not booked' : 'not used yet'}</small>
              </span>
              {onPick && <ArrowRight aria-hidden="true" />}
            </>
          );
          return (
            <li key={key}>
              {onPick ? (
                <button type="button" aria-pressed={key === selected} onClick={() => onPick(key)}>
                  {row}
                </button>
              ) : (
                <div>{row}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
