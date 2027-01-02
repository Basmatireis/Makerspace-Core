import { describe, expect, it } from 'vitest';
import { overlayOf, spokenText } from './overlay';
import type { RenderAnnouncement, RenderScene } from './types';

const item = (id: string, patch: Partial<RenderAnnouncement> = {}): RenderAnnouncement => ({
  id,
  templateId: null,
  showAs: 'banner',
  tone: 'info',
  title: id,
  body: '',
  startsAt: 0,
  ...patch,
});
const sceneWith = (widget: object, hidden = false) =>
  ({ blocks: [{ hidden, widget: { type: 'announcement', templateIds: [], ...widget } }] }) as unknown as RenderScene;
const shown = (scene: RenderScene | null, items: RenderAnnouncement[], now = 0) =>
  overlayOf(scene, items, now).map(({ id }) => id);

describe('announcements over the scene', () => {
  it('lie over a scene without a place for them, and one from a template never does', () => {
    const items = [item('banner'), item('card', { showAs: 'card' }), item('old', { templateId: 't', showAs: null })];
    expect(shown(null, items)).toEqual(['banner', 'card']);
    expect(shown(sceneWith({}, true), items)).toEqual(['banner', 'card']);
    expect(shown(sceneWith({ templateIds: ['t'] }), items)).toEqual([]);
    expect(shown(sceneWith({ whenMany: 'newest' }), items)).toEqual(['card']);
  });

  it('stand in the notice area of a workshop screen, except those over the full screen', () => {
    const items = [item('banner'), item('card', { showAs: 'card' }), item('a', { showAs: 'full' })];
    expect(shown(sceneWith({ type: 'workshop' }), items)).toEqual(['a']);
    expect(shown(sceneWith({ type: 'workshop' }, true), items)).toEqual(['banner', 'card', 'a']);
  });

  it('cover the full screen even when the scene has a place, one after the other', () => {
    const items = [item('a', { showAs: 'full' }), item('b', { showAs: 'full' }), item('banner')];
    expect(shown(sceneWith({}), items)).toEqual(['a']);
    expect(shown(sceneWith({}), items, 12_000)).toEqual(['b']);
    expect(shown(null, items, 24_000)).toEqual(['a', 'banner']);
  });
});

describe('spokenText', () => {
  it('takes turns between German and English, and stays German without an English text', () => {
    const text = { title: 'Pause', body: 'Bis Montag', titleEn: 'Break', bodyEn: null };
    expect(spokenText(text, 0)).toEqual({ title: 'Pause', body: 'Bis Montag' });
    expect(spokenText(text, 30_000)).toEqual({ title: 'Break', body: 'Bis Montag' });
    expect(spokenText({ title: 'Pause', body: '' }, 30_000)).toEqual({ title: 'Pause', body: '' });
  });
});
