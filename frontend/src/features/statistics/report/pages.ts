import { SHARE, type Block } from './model';

/** Blocks that fit beside each other share a row; a page break is a row of its own. */
export function rowsIn(blocks: Block[]) {
  const rows: Block[][] = [];
  let used = 2;
  for (const block of blocks) {
    if (block.type === 'break') {
      rows.push([block]);
      used = 2;
      continue;
    }
    if (used + SHARE[block.width] > 1.001) {
      rows.push([block]);
      used = SHARE[block.width];
    } else {
      rows[rows.length - 1].push(block);
      used += SHARE[block.width];
    }
  }
  return rows;
}
/** Rows run on to the next page where they no longer fit; a heading stays with what follows it. */
export function pagesOf(rows: Block[][], heights: number[], room: number, gap: number) {
  const pages: Block[][][] = [[]];
  let used = 0;
  const tooTall: string[] = [];
  const turn = () => {
    pages.push([]);
    used = 0;
  };
  rows.forEach((row, index) => {
    if (row[0].type === 'break') {
      if (index < rows.length - 1) turn();
      return;
    }
    const own = heights[index] ?? 0;
    const next = rows[index + 1];
    const need =
      own + (row[0].type === 'heading' && next && next[0].type !== 'break' ? gap + (heights[index + 1] ?? 0) : 0);
    if (used && used + need > room) turn();
    if (own > room) tooTall.push(...row.map((block) => block.id));
    pages[pages.length - 1].push(row);
    used += own + gap;
  });
  return { pages, tooTall };
}
