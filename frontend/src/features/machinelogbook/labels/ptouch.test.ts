import { describe, expect, it } from 'vitest';
import { encodeJob, parseStatus, tapePins } from './ptouch';

const status = (overrides: Record<number, number> = {}) => {
  const bytes = new Uint8Array(32);
  bytes.set([0x80, 0x20, 0x42, 0x30]);
  for (const [index, value] of Object.entries(overrides)) bytes[Number(index)] = value;
  return bytes;
};

describe('PT-D600 raster protocol', () => {
  it('frames a job with init, PackBits and raster mode, and ends it with print and cut', () => {
    const job = encodeJob({ width: 1, height: 2, dots: new Uint8Array([0, 0]) });
    expect([...job]).toEqual([0x1b, 0x40, 0x4d, 0x02, 0x1b, 0x69, 0x52, 0x01, 0x5a, 0x1a]);
  });

  it('centres the image on the head with the top row on the highest pin', () => {
    // Two rows, one column: only the top row is printed. Centred, the rows sit on pins 63 (bottom) and 64 (top).
    const job = encodeJob({ width: 1, height: 2, dots: new Uint8Array([1, 0]) });
    const line = [...job.slice(8, 8 + 20)];
    expect(line.slice(0, 4)).toEqual([0x47, 17, 0x00, 15]);
    const data = line.slice(4);
    // Pin 64 is bit 0 of the byte for pins 64–71, which is the eighth byte counted from the end.
    expect(data[16 - 1 - 8]).toBe(0x01);
    expect(data.filter((byte) => byte !== 0)).toHaveLength(1);
  });

  it('maps a full-height image across all 128 pins', () => {
    const dots = new Uint8Array(128).fill(1);
    const job = encodeJob({ width: 1, height: 128, dots });
    expect([...job.slice(12, 28)]).toEqual(new Array(16).fill(0xff));
  });

  it('refuses images higher than the print head', () => {
    expect(() => encodeJob({ width: 1, height: 129, dots: new Uint8Array(129) })).toThrow();
  });

  it('knows the printable pins of the D600 tape widths', () => {
    expect(tapePins(24)).toBe(128);
    expect(tapePins(12)).toBe(76);
    expect(tapePins(36)).toBeNull();
  });

  it('reads tape width, status type and errors from the status block', () => {
    expect(parseStatus(status({ 10: 24 }))).toEqual({ tapeWidthMm: 24, type: 0, errors: [] });
    expect(parseStatus(status({ 8: 0x01, 9: 0x10, 18: 2 }))).toEqual({
      tapeWidthMm: 0,
      type: 2,
      errors: ['No tape is loaded.', 'The cassette cover is open.'],
    });
    expect(parseStatus(new Uint8Array(16))).toBeNull();
  });
});
