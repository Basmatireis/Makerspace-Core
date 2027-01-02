import { describe, expect, it } from 'vitest';
import { spoolShortageText } from './spoolShortage';

describe('spoolShortageText', () => {
  it('speaks up only when the spool has less than the run used', () => {
    expect(spoolShortageText('74.7', '74.7', 'g')).toBeUndefined();
    expect(spoolShortageText(null, '74.7', 'g')).toBeUndefined();
    expect(spoolShortageText('100', '74.7', 'g')).toMatch(/only 74.7 g left.*still book/);
  });

  it('counts what the run took from the spool before', () => {
    expect(spoolShortageText('100', '0', 'g', '100')).toBeUndefined();
    expect(spoolShortageText('101', '0', 'g', '100')).toMatch(/only 100 g left/);
  });
});
