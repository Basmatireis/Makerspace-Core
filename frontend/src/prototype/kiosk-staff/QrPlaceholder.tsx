// Not a real QR code: a deterministic square pattern with the three finder marks, so the layout reads as one.
const size = 21;

function cell(x: number, y: number) {
  return ((x * 7 + y * 13 + x * y * 3) % 5) % 2 === 0;
}

function finder(x: number, y: number) {
  const inCorner = (cx: number, cy: number) => x >= cx && x < cx + 7 && y >= cy && y < cy + 7;
  for (const [cx, cy] of [
    [0, 0],
    [size - 7, 0],
    [0, size - 7],
  ] as const) {
    if (inCorner(cx, cy)) {
      const dx = x - cx;
      const dy = y - cy;
      return dx === 0 || dy === 0 || dx === 6 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4);
    }
  }
  return null;
}

export function QrPlaceholder() {
  const squares = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const fill = finder(x, y) ?? cell(x, y);
      if (fill) squares.push(<rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} />);
    }
  }
  return (
    <svg
      className="proto-qr"
      viewBox={`-2 -2 ${size + 4} ${size + 4}`}
      role="img"
      aria-label="QR code placeholder"
      shapeRendering="crispEdges"
    >
      <rect x={-2} y={-2} width={size + 4} height={size + 4} fill="#fff" />
      <g fill="#161616">{squares}</g>
    </svg>
  );
}
