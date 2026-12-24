import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactElement,
} from 'react';

const SIZE = 28; // avatar diameter in px (1.75rem)
const GAP = 4;
const COUNT = 48; // the "5/8" count at the right end: 2.5rem wide after a 0.5rem gap, as in the closed fan
const PAD = 40; // the fade on the left edge of the open fan, over the text it covers
const STEP = 20;
const FOLD_MS = 160; // keep in step with the transitions of .evl-fan-open in layout.scss // closed: each avatar shows 20 px before the next one covers it

/**
 * Where each avatar sits in the open fan, as offsets from the left of the available width.
 * - Fits in the places column: spread out in place.
 * - Fits in the row: spread out, growing to the left over the text.
 * - Too many: a magnifier like the macOS Dock. The avatars near the pointer are fully visible, the ones further out
 *   overlap more, and the whole fan always fills exactly the available width.
 */
function layout(count: number, available: number, pointer: number | null): number[] {
  const natural = count * SIZE + (count - 1) * GAP;
  // Fits in the column or the row: spread out from the right edge, like the closed fan.
  if (natural <= available) {
    const start = available - natural;
    return Array.from({ length: count }, (_, index) => start + index * (SIZE + GAP));
  }
  if (count < 2) return [Math.max(0, available - SIZE)];
  const x = pointer ?? available;
  const even = (available - SIZE) / (count - 1);
  // Closeness of each gap (between avatar i and i + 1) to the pointer, from 1 (under it) to 0 (far away).
  const near = Array.from({ length: count - 1 }, (_, index) => {
    const middle = (index + 0.5) * even + SIZE / 2;
    return Math.exp(-(((x - middle) / (SIZE * 3.5)) ** 2));
  });
  const full = SIZE + GAP;
  const sumNear = near.reduce((sum, value) => sum + value, 0);
  const rest = near.length - sumNear;
  // The step for far gaps, chosen so the steps add up to the available width.
  const far = rest > 0 ? Math.max(2, (available - SIZE - full * sumNear) / rest) : full;
  const steps = near.map((value) => full * value + far * (1 - value));
  const total = steps.reduce((sum, value) => sum + value, 0);
  const scale = total > 0 ? Math.min(1, (available - SIZE) / total) : 1;
  const out = [0];
  for (const step of steps) out.push(out[out.length - 1] + step * scale);
  return out;
}

/**
 * The row's background image (the hatching of programme items), continued exactly: the gradient is drawn over the
 * row's padding box, so the open fan uses the same size and shifts it by its own offset inside that box.
 */
function textureOf(row: HTMLElement, left: number): CSSProperties {
  const style = getComputedStyle(row);
  if (!style.backgroundImage || style.backgroundImage === 'none') return {};
  const box = row.getBoundingClientRect();
  return {
    backgroundImage: style.backgroundImage,
    backgroundSize: `${row.clientWidth}px ${row.clientHeight}px`,
    backgroundPosition: `${box.left + row.clientLeft - left}px 0`,
    backgroundRepeat: 'no-repeat',
  };
}

/** The colour behind the row, so the open fan can cover the text under it. */
function backgroundOf(element: HTMLElement | null): string {
  for (let node = element; node; node = node.parentElement) {
    const colour = getComputedStyle(node).backgroundColor;
    if (colour && colour !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(colour)) return colour;
  }
  return 'white';
}

/**
 * PROTOTYPE: avatars of a place or attendee list. Closed, they overlap in the places column (the leftmost at the
 * bottom). Hovering opens them: they spread out to the left over the row's text, never over the button column, and
 * follow the pointer when there are more than fit.
 */
export function Fan({
  dots,
  count,
  max = 10,
  label,
  onClick,
}: {
  dots: ReactElement[];
  count: string;
  max?: number;
  label?: string;
  onClick?: () => void;
}) {
  const box = useRef<HTMLSpanElement>(null);
  // Closed, the fan never runs into the button column: as many avatars as the column holds, then "+N". The estimate
  // from the width is checked against the real layout below, since "+N" and the count vary in width.
  const [room, setRoom] = useState(max);
  useEffect(() => {
    const element = box.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      const width = element.getBoundingClientRect().width;
      setRoom(Math.max(2, Math.min(max, Math.floor((width - COUNT - SIZE) / STEP) + 1)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [max]);
  const places = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    const row = places.current;
    if (element && row && room > 2 && row.scrollWidth > element.clientWidth + 0.5) setRoom(room - 1);
  }, [room, dots.length]);
  const [open, setOpen] = useState<{
    width: number;
    background: string;
    texture: CSSProperties;
    top: number;
    height: number;
    right: number;
    /** The count's width with its gap: "5/8" fits the default, "12 coming" needs more. */
    count: number;
  } | null>(null);
  const [pointer, setPointer] = useState<number | null>(null);
  // Opening and closing animate between the closed and the open layout: mount closed, then spread out; on leave,
  // fold back and unmount once the transition is over.
  const [expanded, setExpanded] = useState(false);
  const leaving = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!open || expanded) return undefined;
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setExpanded(true)));
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the overlay mounts
  }, [open]);
  useEffect(() => () => window.clearTimeout(leaving.current), []);

  const closed =
    dots.length > room
      ? [
          ...dots.slice(0, room - 1),
          <i key="more" className="od-av od-av--more">
            +{dots.length - room + 1}
          </i>,
        ]
      : dots;

  const enter = (event: MouseEvent) => {
    window.clearTimeout(leaving.current);
    if (open) {
      setExpanded(true);
      return;
    }
    const element = box.current;
    const row = element?.closest<HTMLElement>('.od-row, .evl-event-attend');
    if (!element || !row) return;
    const column = element.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    // Never over the buttons: stop a little before the action column.
    const action = row.querySelector<HTMLElement>('.od-act, .evl-row-tools');
    const right = Math.min(column.right, (action?.getBoundingClientRect().left ?? column.right + 8) - 8);
    const text = row.querySelector<HTMLElement>('.evl-what, .evl-slotname');
    const furthest = Math.min(column.left, text?.getBoundingClientRect().left ?? column.left);
    const label = places.current?.querySelector<HTMLElement>('.od-places__n');
    const count = Math.max(COUNT, Math.ceil(label?.getBoundingClientRect().width ?? 0) + 8);
    // Cover only as much of the text as the avatars need, at most up to where the text starts.
    const needed = dots.length * SIZE + (dots.length - 1) * GAP + count + PAD;
    const width = Math.min(right - furthest, Math.max(right - column.left, needed));
    const left = right - width;
    setOpen({
      width,
      background: backgroundOf(row),
      // The row's own texture (the hatching of programme items), lined up with the row behind it.
      texture: textureOf(row, left),
      // The open fan fills the row between its dividing lines, never over them.
      top: rowBox.top + row.clientTop - column.top,
      height: row.clientHeight,
      right: column.right - right,
      count,
    });
    setPointer(event.clientX - left - PAD);
  };

  const available = open ? open.width - open.count - PAD : 0;
  // Where each avatar sits in the closed fan, so the open one grows out of it and folds back into it.
  const shown = Math.min(closed.length, dots.length);
  const folded = dots.map((_dot, index) => available - SIZE - (shown - 1 - Math.min(index, shown - 1)) * STEP);
  const closedWidth = (shown - 1) * STEP + SIZE + (open?.count ?? COUNT);
  const positions = open ? (expanded ? layout(dots.length, available, pointer) : folded) : [];
  const focus = pointer ?? available;

  return (
    <span
      ref={box}
      className="evl-fanbox"
      // Screen readers get the label (with the names where known) instead of the avatars.
      aria-label={label}
      role={onClick ? 'button' : label ? 'img' : undefined}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- role is button whenever tabIndex is set
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (key) => {
              if (key.key === 'Enter' || key.key === ' ') {
                key.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      onMouseEnter={enter}
      onMouseLeave={() => {
        setExpanded(false);
        setPointer(null);
        leaving.current = window.setTimeout(() => setOpen(null), FOLD_MS);
      }}
    >
      <span
        ref={places}
        className="od-places"
        aria-hidden={label ? true : undefined}
        style={open ? { visibility: 'hidden' } : undefined}
      >
        <span className="od-places__dots evl-fan">{closed}</span>
        <span className="od-places__n">{count}</span>
      </span>
      {open && (
        <span
          aria-hidden
          className="evl-fan-open"
          style={
            {
              width: open.width,
              top: open.top,
              height: open.height,
              right: open.right,
              '--evl-row-bg': open.background,
              // Unfolds from the closed fan's width to the left.
              clipPath: expanded ? 'inset(0 0 0 0)' : `inset(0 0 0 ${Math.max(0, open.width - closedWidth)}px)`,
              // The row's colour fades in while the fan spreads out and fades away while it folds back.
              backgroundColor: expanded ? open.background : 'transparent',
              ...(expanded ? open.texture : {}),
            } as CSSProperties
          }
          onMouseMove={(event) => setPointer(event.clientX - event.currentTarget.getBoundingClientRect().left - PAD)}
        >
          <span className="evl-fan-open__track" style={{ width: available }}>
            {dots.map((dot, index) => (
              <span
                key={dot.key ?? index}
                className="evl-fan-open__item"
                style={{
                  left: positions[index],
                  opacity: expanded || index < shown - 1 || index === dots.length - 1 ? 1 : 0,
                  zIndex: 1000 - Math.round(Math.abs(focus - (positions[index] + SIZE / 2))),
                }}
              >
                {dot}
              </span>
            ))}
          </span>
          <span className="od-places__n evl-fan-open__count" style={{ inlineSize: open.count - 8 }}>
            {count}
          </span>
        </span>
      )}
    </span>
  );
}
