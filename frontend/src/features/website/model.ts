import { useEffect, useState } from 'react';
import type { WebsiteNotice, WebsitePost, WebsiteText } from '../../api/generated/models';
import { ApiError } from '../../api/http-client';
import { formatDateTime } from '../../app/dateTime';
import { hasPermission, PermissionId } from '../auth/permissions';
import { useCurrentUser } from '../auth/auth';
import { websitePaths } from './paths';

/** A text as the form fields hold it; English is optional and empty then. */
export type TextDraft = { de: string; en: string };

export const emptyText = (): TextDraft => ({ de: '', en: '' });
export const textDraft = (text: WebsiteText | null | undefined): TextDraft => ({
  de: text?.de ?? '',
  en: text?.en ?? '',
});
export const textRequest = (draft: TextDraft): WebsiteText => ({ de: draft.de.trim(), en: draft.en.trim() || null });
export const optionalTextRequest = (draft: TextDraft): WebsiteText | null =>
  draft.de.trim() || draft.en.trim() ? textRequest(draft) : null;
export const optionalLine = (value: string): string | null => value.trim() || null;

/** What somebody may do in the website area. Everything that is or becomes public needs the right to publish too. */
export function useWebsiteRights() {
  const user = useCurrentUser();
  const canManage = hasPermission(user, PermissionId.websitemanage);
  return { canManage, canPublish: canManage && hasPermission(user, PermissionId.websitepublish) };
}

export type Status = { label: string; type: 'green' | 'blue' | 'gray'; detail?: string };

export function postStatus(post: Pick<WebsitePost, 'publishedAt'>, now: number): Status {
  if (!post.publishedAt) return { label: 'Draft', type: 'gray' };
  const detail = formatDateTime(post.publishedAt);
  return Date.parse(post.publishedAt) > now
    ? { label: 'Planned', type: 'blue', detail }
    : { label: 'Published', type: 'green', detail };
}

export function noticeStatus(notice: Pick<WebsiteNotice, 'published' | 'startsAt' | 'endsAt'>, now: number): Status {
  if (!notice.published) return { label: 'Draft', type: 'gray' };
  if (Date.parse(notice.endsAt) <= now) return { label: 'Ended', type: 'gray' };
  return Date.parse(notice.startsAt) > now ? { label: 'Planned', type: 'blue' } : { label: 'Active', type: 'green' };
}

/** The notice the website shows now: of the active ones, the one that started last. */
export function currentNotice(notices: readonly WebsiteNotice[], now: number): WebsiteNotice | undefined {
  return notices
    .filter((notice) => noticeStatus(notice, now).label === 'Active')
    .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt))[0];
}

/**
 * The stored choice behind an article's checkbox. An article that ends up as its material type says stores nothing, so
 * it follows the type later on.
 */
export const shownChoice = (checked: boolean, typeShowsAll: boolean): boolean | null =>
  checked === typeShowsAll ? null : checked;

/** Matches what the server accepts as the target of a button. */
export const isButtonTarget = (value: string) =>
  /^https:\/\/[^\s/@\\]+/.test(value) || /^mailto:\S+@\S+$/.test(value) || /^\/(?![/\\])[^\s\\]*$/.test(value);

export function errorMessage(error: unknown, fallback = 'The request failed. Try again.'): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

type ErrorBody = { code?: string; details?: { references?: unknown } };
const bodyOf = (error: unknown): ErrorBody | undefined =>
  error instanceof ApiError ? (error.data as ErrorBody | undefined) : undefined;

/** A write quoted an outdated version: somebody else changed the entry. */
export const isStaleWrite = (error: unknown) => bodyOf(error)?.code === 'stale_write';

export type WebsiteReference = { kind: string; id: string; name: string };

/** What blocks a deletion (409 `website_in_use`), or null for any other error. */
export function inUseReferences(error: unknown): WebsiteReference[] | null {
  if (bodyOf(error)?.code !== 'website_in_use') return null;
  const raw = bodyOf(error)?.details?.references;
  return Array.isArray(raw) ? (raw as WebsiteReference[]) : [];
}

const REFERENCES: Record<string, { label: string; href: (id: string) => string }> = {
  post: { label: 'Post', href: websitePaths.post },
  device: { label: 'Device', href: websitePaths.device },
  notice: { label: 'Notice', href: () => websitePaths.notices },
  color: { label: 'Colour', href: () => `${websitePaths.images}?tab=colours` },
};
export const referenceOf = (reference: WebsiteReference) =>
  REFERENCES[reference.kind] ?? { label: reference.kind, href: () => websitePaths.posts };

/** Gives the focus back to what opened a dialog that is unmounted to close it, which Carbon's Modal does not do. */
export function useReturnFocus() {
  const [launcher] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (launcher instanceof HTMLElement && launcher.isConnected) launcher.focus();
    },
    [launcher],
  );
}
