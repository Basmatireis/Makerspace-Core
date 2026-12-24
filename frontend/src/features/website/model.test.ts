import { describe, expect, it } from 'vitest';
import {
  currentNotice,
  isButtonTarget,
  noticeStatus,
  optionalTextRequest,
  postStatus,
  shownChoice,
  textRequest,
} from './model';
import { noticeFixture } from './testFixtures';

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

  it('picks the active notice that started last', () => {
    const older = noticeFixture({ id: 'older', startsAt: '2026-12-01T00:00:00Z' });
    const newer = noticeFixture({ id: 'newer', startsAt: '2026-12-20T00:00:00Z' });
    const draft = noticeFixture({ id: 'draft', startsAt: '2026-12-23T00:00:00Z', published: false });
    const ended = noticeFixture({ id: 'ended', startsAt: '2026-12-22T00:00:00Z', endsAt: '2026-12-24T12:00:00Z' });
    expect(currentNotice([older, newer, draft, ended], now)?.id).toBe('newer');
    expect(noticeStatus(ended, now).label).toBe('Ended');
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
