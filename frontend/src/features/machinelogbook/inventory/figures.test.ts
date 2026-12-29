import { describe, expect, it } from 'vitest';
import { alignAmounts } from './History';
import { priceDecimals } from './PriceLines';

describe('numbers that line up', () => {
  it('gives all amounts of a history the same decimals', () => {
    expect(alignAmounts(['+1,000 g', '−44.26 g', '−0.5 g'])).toEqual(['+1,000.00 g', '−44.26 g', '−0.50 g']);
    expect(alignAmounts(['+2 pieces', '−1 piece'])).toEqual(['+2 pieces', '−1 piece']);
  });

  it('makes room only when a price has more than cents', () => {
    expect(priceDecimals([0.05, 12, null])).toBeUndefined();
    expect(priceDecimals([0.05, 0.035, null])).toBe(3);
  });
});
