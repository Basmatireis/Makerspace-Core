import { describe, expect, it } from 'vitest';
import { DARK_TEXT, hardToRead, textOnImage, WHITE_TEXT } from './artwork';

describe('text on an image', () => {
  it('takes the colour that is readable on more of the image', () => {
    expect(textOnImage([0.9, 0.8, 0.02])).toBe(DARK_TEXT);
    expect(textOnImage([0.01, 0.05, 0.9])).toBe(WHITE_TEXT);
  });
  it('knows the share that is hard to read', () => {
    expect(hardToRead([1, 0.9, 0, 0.01], WHITE_TEXT)).toBe(0.5);
    expect(hardToRead([], WHITE_TEXT)).toBe(0);
  });
});
