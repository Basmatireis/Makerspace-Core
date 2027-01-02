/* eslint-disable react-refresh/only-export-components -- the drawings and the choice among them belong together */
import type { ReactNode } from 'react';
import type { MaterialKind } from '../../../api/generated/models';

type Drawing = 'spool' | 'rolls' | 'cup' | 'film' | 'sticker' | 'sheets' | 'ink';

const LINES: Partial<Record<Drawing, ReactNode>> = {
  cup: (
    <>
      <path d="M14 20h30v28a6 6 0 0 1-6 6H20a6 6 0 0 1-6-6zM44 27h5a6 6 0 0 1 6 6v3a6 6 0 0 1-6 6h-5" />
      <path className="inv-art__hint" d="M29 43c-6-4-8-7-8-10a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 3-2 6-8 10z" />
      <path d="M22 14c0-3 3-3 3-6M33 14c0-3 3-3 3-6" />
    </>
  ),
  film: (
    <>
      <ellipse cx="16" cy="20" rx="6" ry="10" />
      <path d="M16 10h36v20H22M52 30v24H22c-3 0-6-3-6-8V30" />
      <ellipse cx="16" cy="20" rx="1.5" ry="3" />
      <path className="inv-art__hint" d="M29 42l6-6 9 9" />
    </>
  ),
  sticker: (
    <>
      <path d="M12 12h40v26L38 52H12z" />
      <path className="inv-art__hint" d="M52 38H38v14z" />
      <path d="M22 24h20M22 32h12" />
    </>
  ),
};
const MAX_ROLLS = 10;
const MAX_SHEETS = 5;
const MAX_BOTTLES = 6;
const BOTTLE_WIDTH = 17;
/** What comes as flat sheets, most of it for the laser cutter. */
const SHEETS = /wood|mdf|acryl|plexi|sheet|board|cork|felt|leather/i;

function Spool({ colors }: { colors: string[] }) {
  const radius = 19;
  const round = 2 * Math.PI * radius;
  const part = round / colors.length;
  return (
    <>
      <circle cx="32" cy="32" r="29" className="inv-art__plate" />
      {colors.map((color, index) => (
        <circle
          key={index}
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="13"
          strokeDasharray={`${part + 0.3} ${round}`}
          strokeDashoffset={-part * index}
          transform="rotate(-90 32 32)"
        />
      ))}
      {[15.5, 19, 22.5].map((r) => (
        <circle key={r} cx="32" cy="32" r={r} className="inv-art__wind" />
      ))}
      <circle cx="32" cy="32" r="25.5" />
      <circle cx="32" cy="32" r="12.5" className="inv-art__plate" />
      <circle cx="32" cy="32" r="5" />
      <path d="M32 19.5V27M32 37v7.5M19.5 32H27M37 32h7.5" />
    </>
  );
}

function Rolls({ colors }: { colors: string[] }) {
  const single = colors.length === 1;
  const width = single ? 18 : 48 / Math.min(colors.length, MAX_ROLLS);
  return colors.slice(0, MAX_ROLLS).map((color, index) => {
    const x = single ? 23 : 8 + index * width;
    const top = 13 + (index % 3) * 3;
    return (
      <g key={index}>
        <path d={`M${x} ${top}v${54 - top}a${width / 2} 2.5 0 0 0 ${width} 0V${top}`} style={{ fill: color }} />
        <ellipse cx={x + width / 2} cy={top} rx={width / 2} ry="2.5" className="inv-art__plate" />
      </g>
    );
  });
}

/** Lying on top of each other, the first colour on top. */
function Sheets({ colors }: { colors: string[] }) {
  const list = colors.slice(0, MAX_SHEETS);
  const step = 7;
  const top = 24 - ((list.length - 1) * step) / 2;
  return list
    .map((color, index) => {
      const y = top + index * step;
      return <path key={index} d={`M32 ${y - 14}L60 ${y}v5L32 ${y + 19}L4 ${y + 5}v-5z`} style={{ fill: color }} />;
    })
    .reverse()
    .concat(<path key="edge" d={`M4 ${top}l28 14 28-14M32 ${top + 14}v5`} />);
}

/** Bottles of ink: a single one large, from four on in two rows with the second one in front. */
function Bottles({ colors }: { colors: string[] }) {
  const list = colors.slice(0, MAX_BOTTLES);
  const behind = list.length > 3 ? Math.floor(list.length / 2) : 0;
  const rows = behind > 0 ? [list.slice(0, behind), list.slice(behind)] : [list];
  return rows.map((row, rowIndex) => {
    const top = rows.length === 1 ? 14 : 2 + rowIndex * 22;
    const step = row.length > 1 ? Math.min(20, (60 - BOTTLE_WIDTH) / (row.length - 1)) : 0;
    const start = 32 - (step * (row.length - 1) + BOTTLE_WIDTH) / 2;
    const place = colors.length === 1 ? 'translate(19 4) scale(1.5)' : null;
    return row.map((color, index) => (
      <g key={`${rowIndex}-${index}`} transform={place ?? `translate(${start + index * step} ${top})`}>
        <path d="M5 8v2c0 3-5 3-5 7v18a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V17c0-4-5-4-5-7V8z" style={{ fill: color }} />
        <path d="M4 1h9v7H4z" className="inv-art__plate" />
      </g>
    ));
  });
}

/** The drawing follows from the kind and the name, like the drawings of the machines. Parts for sale have none. */
export function drawingOf(kind: MaterialKind, name: string): Drawing | null {
  if (kind === 'part') return null;
  if (kind === 'filament') return 'spool';
  if (/\bink\b|tinte/i.test(name)) return 'ink';
  if (/subli|cup|tasse/i.test(name)) return 'cup';
  if (/sticker/i.test(name)) return 'sticker';
  if (SHEETS.test(name)) return 'sheets';
  return /film/i.test(name) ? 'film' : 'rolls';
}

/** A small drawing of a machine material in the colours it is in stock in. */
export function MaterialArt({
  kind,
  name,
  colors,
  size,
}: {
  kind: MaterialKind;
  /** Name of the material type. */
  name: string;
  colors: string[];
  size: number;
}) {
  const drawing = drawingOf(kind, name);
  if (!drawing) return null;
  // Without a colour the material is drawn in a neutral grey that shows on both themes.
  const list = colors.length > 0 ? colors : ['#8d8d8d'];
  return (
    <svg className="inv-art" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      {drawing === 'spool' && <Spool colors={list} />}
      {drawing === 'rolls' && <Rolls colors={list} />}
      {drawing === 'sheets' && <Sheets colors={list} />}
      {drawing === 'ink' && <Bottles colors={list} />}
      {LINES[drawing]}
    </svg>
  );
}
