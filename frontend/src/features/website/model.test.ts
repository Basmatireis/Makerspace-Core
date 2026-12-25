import { describe, expect, it } from 'vitest';
import { isButtonTarget, optionalTextRequest, postStatus, shownChoice, textRequest } from './model';

const now = Date.parse('2026-12-24T12:00:00Z');

describe('website model', () => {
  it('sends an empty English text as none', () => {
    expect(textRequest({ de: ' Hallo ', en: ' ' })).toEqual({ de: 'Hallo', en: null });
    expect(optionalTextRequest({ de: ' ', en: '' })).toBeNull();
  });

  it('tells drafts, planned and published posts apart', () => {
    expect(postStatus({ publishedAt: null }, now).label).toBe('Draft');
    expect(postStatus({ publishedAt: '2026-12-25T00:00:00Z' }, now).label).toBe('Planned');
    expect(postStatus({ publishedAt: '2026-12-24T12:00:00Z' }, now).label).toBe('Published');
  });

  it('stores a choice only where an article differs from its type', () => {
    expect(shownChoice(true, true)).toBeNull();
    expect(shownChoice(false, true)).toBe(false);
    expect(shownChoice(true, false)).toBe(true);
    expect(shownChoice(false, false)).toBeNull();
  });

  it('accepts the same button targets as the server', () => {
    for (const target of ['https://example.org', 'mailto:hallo@example.org', '/material', '/'])
      expect(isButtonTarget(target), target).toBe(true);
    for (const target of ['http://example.org', 'javascript:alert(1)', '//evil.example', '/\\evil.example', 'material'])
      expect(isButtonTarget(target), target).toBe(false);
  });
});
