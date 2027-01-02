import { describe, expect, it } from 'vitest';
import { toneOf } from './colour';

describe('toneOf', () => {
  it('marks tones of black and white', () => {
    expect(['#000000', '#161616', '#2b2d33'].map(toneOf)).toEqual(['is-dark', 'is-dark', 'is-dark']);
    expect(['#ffffff', '#f5f1e6'].map(toneOf)).toEqual(['is-light', 'is-light']);
  });

  it('leaves dark and light colours as they are', () => {
    expect(['#142b9f', '#000080', '#ffff00', '#808080'].map(toneOf)).toEqual(['', '', '', '']);
  });
});
