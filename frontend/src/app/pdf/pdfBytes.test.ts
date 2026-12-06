import { describe, expect, it } from 'vitest';
import { NotAPdfError, assertPdfBytes } from './pdfBytes';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('assertPdfBytes', () => {
  it('accepts a PDF signature at the start or within the first 1024 bytes', () => {
    expect(() => assertPdfBytes(bytes('%PDF-1.7\n%âãÏÓ'))).not.toThrow();
    expect(() => assertPdfBytes(bytes(`${' '.repeat(1000)}%PDF-1.4`))).not.toThrow();
  });

  it('rejects an HTML page served in place of the PDF', () => {
    expect(() => assertPdfBytes(bytes('<!DOCTYPE html><html><head><meta charset="utf-8">'))).toThrow(NotAPdfError);
  });

  it('rejects empty content and a signature beyond the first 1024 bytes', () => {
    expect(() => assertPdfBytes(new Uint8Array())).toThrow(NotAPdfError);
    expect(() => assertPdfBytes(bytes(`${' '.repeat(1024)}%PDF-1.4`))).toThrow(NotAPdfError);
  });
});
