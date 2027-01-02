import type { SignageAnnouncementWidget, SignagePlayerLiveAnnouncement } from '../../../api/generated/models';
import type { RenderAnnouncement, RenderScene } from './types';

/** An announcement with an English text shows each language this long. */
const LANGUAGE_MS = 30_000;
/** Several announcements over the full screen take turns. */
const FULL_MS = 12_000;

/** Whether a widget shows an announcement. One over the full screen never stands in a widget: it would show twice. */
export const inWidget = (
  item: Pick<RenderAnnouncement, 'templateId' | 'showAs'>,
  widget: Pick<SignageAnnouncementWidget, 'templateIds'>,
) =>
  item.showAs !== 'full' &&
  (item.templateId === null || widget.templateIds.length === 0 || widget.templateIds.includes(item.templateId));

/** What lies over the scene: announcements without a template that the scene itself has no place for. */
export function overlayOf(
  scene: Pick<RenderScene, 'blocks'> | null,
  announcements: readonly RenderAnnouncement[],
  now: number,
): RenderAnnouncement[] {
  const visible = (scene?.blocks ?? []).filter((block) => !block.hidden);
  const widgets = visible.flatMap((block) => (block.widget.type === 'announcement' ? [block.widget] : []));
  // The workshop screen has an area for notices, where they take turns.
  const takesAll = visible.some((block) => block.widget.type === 'workshop');
  // A widget that shows only the newest one has no place for the others.
  const placed = widgets.flatMap((widget) => {
    const matching = announcements.filter((item) => inWidget(item, widget));
    return widget.whenMany === 'newest' ? matching.slice(0, 1) : matching;
  });
  const over = announcements.filter(
    (item) => item.showAs && !placed.includes(item) && !(takesAll && item.showAs !== 'full'),
  );
  const full = over.filter((item) => item.showAs === 'full');
  const shown = full[Math.floor(now / FULL_MS) % Math.max(1, full.length)];
  return over.filter((item) => item.showAs !== 'full' || item === shown);
}

/** The text of an announcement in the language whose turn it is; German without an English one. */
export function spokenText(
  item: Pick<SignagePlayerLiveAnnouncement, 'title' | 'body'> &
    Partial<Pick<SignagePlayerLiveAnnouncement, 'titleEn' | 'bodyEn'>>,
  now: number,
): { title: string; body: string } {
  const english = Math.floor(now / LANGUAGE_MS) % 2 === 1;
  return {
    title: (english && item.titleEn) || item.title,
    body: (english && item.bodyEn) || item.body,
  };
}
