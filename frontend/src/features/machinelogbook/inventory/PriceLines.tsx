/* eslint-disable react-refresh/only-export-components -- how prices are written and the lines that show them belong together */
import { WarningAltFilled } from '@carbon/icons-react';
import type { PricingGroup } from '../../../api/generated/models';
import { formatDate } from '../../../app/dateTime';
import { decimalText, parseDecimalText } from '../../../app/decimalInput';
import { Figure } from './Figure';
import { rateFor, ruleAt, useSavePrice, type PriceBook, type PriceLevel, type PurchaseCost } from './prices';
import { PropertyLine } from './PropertyLine';

/** Small rates such as €0.035 per gram keep the digits that matter, everything else has cents. */
export const rateNumber = (rate: number) =>
  new Intl.NumberFormat('en-IE', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: rate !== 0 && Math.abs(rate) < 1 ? 4 : 2,
  }).format(rate);

/** Room for decimals in a list of prices: undefined when all have cents only. */
export const priceDecimals = (prices: readonly (number | null)[]) => {
  const most = Math.max(
    2,
    ...prices.map((price) => (price === null ? 0 : (rateNumber(price).split('.')[1]?.length ?? 0))),
  );
  return most > 2 ? most : undefined;
};

/** A price as it stands in a list: aligned at the decimal point, with a sign when it is below what the stock cost. */
export function PriceFigure({
  price,
  unit,
  decimals,
  warning,
}: {
  price: number | null;
  /** Unit label, e.g. "g" or "h". */
  unit: string;
  /** `priceDecimals` of the whole list. */
  decimals?: number;
  warning?: string;
}) {
  if (price === null)
    return (
      <span className="inv-noprice">
        <WarningAltFilled aria-hidden="true" />
        No price
      </span>
    );
  if (price === 0) return <span>Free</span>;
  return (
    <Figure text={rateNumber(price)} digits={4} decimals={decimals} warning={warning}>
      {' '}
      <em>/ {unit}</em>
    </Figure>
  );
}

const rateProblem = (text: string) =>
  text === '' || parseDecimalText(text) !== null ? null : 'Enter a number, e.g. 0.05';

/** The prices of one thing: the normal price, then what each price group pays instead. */
export function PriceLines({
  id,
  book,
  levels,
  unit,
  canManage,
  startOpen,
}: {
  id: string;
  book: PriceBook;
  /** What is priced, then what it falls back to. */
  levels: readonly PriceLevel[];
  unit: string;
  canManage: boolean;
  startOpen?: boolean;
}) {
  const save = useSavePrice();
  const [level, ...wider] = levels;
  const { normal } = book;
  if (!normal) return <p className="inv-quiet">Prices need an active default price group.</p>;
  const ownNormal = ruleAt(normal, level.target);
  const normalRate = rateFor(book, levels);

  const line = (group: PricingGroup) => {
    const own = ruleAt(group, level.target);
    const isNormal = group.id === normal.id;
    // What counts while the group has nothing of its own here.
    const fallback = isNormal
      ? rateFor(book, wider)
      : ownNormal
        ? normalRate
        : wider.length > 0
          ? rateFor(book, wider, group)
          : null;
    const empty =
      fallback === null
        ? isNormal
          ? 'Set price'
          : 'No price'
        : !isNormal && fallback === normalRate
          ? 'as normal'
          : `${rateNumber(fallback)} / ${unit}`;
    return (
      <PropertyLine
        key={group.id}
        id={`${id}-${group.id}`}
        label={isNormal ? 'Normal price' : group.name}
        strong={isNormal}
        startOpen={startOpen && isNormal}
        numeric
        value={own ? decimalText(own.rate) : ''}
        suffix={`€ / ${unit}`}
        written={own && `${rateNumber(Number(own.rate))} / ${unit}`}
        placeholder={fallback === null ? '' : decimalText(fallback)}
        empty={empty}
        validate={rateProblem}
        onSave={
          canManage
            ? (text) => save.mutateAsync({ group, target: level.target, rate: text ? parseDecimalText(text) : null })
            : undefined
        }
      />
    );
  };
  return (
    <div className="inv-lines">
      {line(normal)}
      {book.groups.filter((group) => group.id !== normal.id).map(line)}
    </div>
  );
}

const range = (values: number[]) => {
  const low = Math.min(...values);
  const high = Math.max(...values);
  return low === high ? rateNumber(low) : `${rateNumber(low)} – ${rateNumber(high)}`;
};

/** What the articles cost on average and the last time, each with a warning when the normal price is below it. */
export function PurchaseCostLines({
  price,
  costs,
  unit,
}: {
  price: number | null;
  costs: readonly PurchaseCost[];
  unit: string;
}) {
  const averages = costs.flatMap((cost) => cost.average ?? []);
  const lasts = costs.flatMap((cost) => cost.last ?? []);
  const line = (label: string, values: number[]) =>
    values.length > 0 && (
      <div className="inv-line inv-line--fixed">
        <span>{label}</span>
        <b>
          {price !== null && price > 0 && price < Math.max(...values) && (
            <WarningAltFilled aria-label="The normal price is below it" />
          )}
          {range(values)} / {unit}
        </b>
      </div>
    );
  if (averages.length === 0 && lasts.length === 0) return null;
  return (
    <div className="inv-lines inv-lines--cost">
      {line('Purchase cost, average', averages)}
      {line(
        lasts.length === 1 ? `Last purchase, ${formatDate(lasts[0].occurredAt)}` : 'Last purchase',
        lasts.map((last) => last.cost),
      )}
    </div>
  );
}
