import { useState } from 'react';
import { euro } from './compute';
import { useSay } from './report/mode';

const nice = (value: number) => {
  const size = 10 ** Math.floor(Math.log10(Math.max(1, value)));
  return ([1, 2, 5, 10].find((step) => step * size >= value) ?? 10) * size;
};
/** Income upwards, expenses downwards, on one scale. */
export function Flow({
  rows,
  selected,
  onSelect,
}: {
  rows: { key: string; label: string; title: string; income: number; spent: number }[];
  selected?: string;
  onSelect: (key: string) => void;
}) {
  const say = useSay();
  const step = nice(Math.max(1, ...rows.map((row) => row.income), ...rows.map((row) => row.spent)) / 3);
  const up = Math.max(1, Math.ceil(Math.max(0, ...rows.map((row) => row.income)) / step));
  const down = Math.max(1, Math.ceil(Math.max(0, ...rows.map((row) => row.spent)) / step));
  const lines = up + down;
  const height = lines * step;
  const every = Math.ceil(rows.length / 12);
  const [over, setOver] = useState(-1);
  const tip = rows[over];
  return (
    <div className="st-flow" role="group" aria-label="Income and expenses" onPointerLeave={() => setOver(-1)}>
      <div className="st-flow__axis" aria-hidden="true">
        {Array.from({ length: lines + 1 }, (_, index) => (
          <span key={index} style={{ insetBlockStart: `${(index / lines) * 100}%` }}>
            {say(euro((up - index) * step).replace('.00', ''))}
          </span>
        ))}
      </div>
      <div className="st-flow__plot">
        {Array.from({ length: lines + 1 }, (_, index) => (
          <hr
            key={index}
            className={index === up ? 'is-zero' : undefined}
            style={{ insetBlockStart: `${(index / lines) * 100}%` }}
          />
        ))}
        {rows.map((row) => (
          <button
            type="button"
            key={row.key}
            aria-pressed={row.key === selected}
            onPointerEnter={() => setOver(rows.indexOf(row))}
            aria-label={`${row.title}, income ${euro(row.income)}, expenses ${euro(row.spent)}`}
            onClick={() => onSelect(row.key)}
          >
            <i style={{ insetBlockEnd: `${(down / lines) * 100}%`, blockSize: `${(row.income / height) * 100}%` }} />
            <b style={{ insetBlockStart: `${(up / lines) * 100}%`, blockSize: `${(row.spent / height) * 100}%` }} />
          </button>
        ))}
        {tip && (
          <div
            className="st-tip"
            aria-hidden="true"
            style={
              over < rows.length / 2
                ? { insetInlineStart: `calc(${((over + 1) / rows.length) * 100}% + 0.5rem)` }
                : { insetInlineEnd: `calc(${((rows.length - over) / rows.length) * 100}% + 0.5rem)` }
            }
          >
            <span>{tip.title}</span>
            <div>
              <i style={{ background: 'var(--st-1)' }} />
              <strong>{euro(tip.income)}</strong>
              <span>Income</span>
            </div>
            <div>
              <i style={{ background: 'var(--st-2)' }} />
              <strong>{euro(tip.spent)}</strong>
              <span>Expenses</span>
            </div>
          </div>
        )}
      </div>
      <div className="st-flow__labels" aria-hidden="true">
        {rows.map((row, index) => (
          <span key={row.key}>
            {index % every === 0 && (
              <span className={index % (every * 2) ? 'is-more' : undefined}>{say(row.label)}</span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
