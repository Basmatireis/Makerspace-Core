import { useMemo } from 'react';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api/http-client';
import { getDownloadMediaUrl, listMedia } from '../../api/generated/media/media';
import type { MediaFolder, MediaItem, MediaLibrary, MediaUse } from '../../api/generated/models';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { formatBytes, formatDuration } from '../signage/helpers';
import { signagePaths } from '../signage/paths';
import { websitePaths } from '../website/paths';

export const mediaKeys = { all: ['media'] as const };

/** All media with their folders, sorted the way a slideshow shows a folder: by name. */
export const mediaQuery = () =>
  queryOptions({ queryKey: mediaKeys.all, queryFn: ({ signal }) => listMedia({ signal }) });

/** Content-addressed URL: the digest lets the browser cache the bytes for a year. Without a known digest it is not cached. */
export const mediaContentUrl = (id: string, sha256?: string) =>
  getDownloadMediaUrl(id, sha256 ? { v: sha256 } : undefined);

export const errorMessage = (error: unknown, fallback = 'The request failed. Try again.') =>
  error instanceof Error && error.message ? error.message : fallback;

export const isStaleWrite = (error: unknown) =>
  error instanceof ApiError && (error.data as { code?: string } | undefined)?.code === 'stale_write';

/** What the person may do with media; the server decides for good. */
export function useMediaRights() {
  const user = useCurrentUser();
  const may = (...permissions: PermissionId[]) => permissions.some((permission) => hasPermission(user, permission));
  const screens = may(PermissionId.signagecontentmanage);
  return {
    canRead: may(PermissionId.websiteread, PermissionId.signageread, PermissionId.signageoverride),
    canManage: screens || may(PermissionId.websitemanage),
    canUploadImages: screens || may(PermissionId.websitemanage, PermissionId.signageoverride),
    /** Videos and fonts, and what is in a folder that a screen shows. */
    canManageScreens: screens,
  };
}

/** The address of a picture by its id, for places that only know the id. */
export function useMediaUrl(): (id: string) => string {
  const { canRead } = useMediaRights();
  const items = useQuery({ ...mediaQuery(), enabled: canRead }).data?.items;
  return (id) => mediaContentUrl(id, items?.find((item) => item.id === id)?.sha256);
}

/** Shows what changed: media here, and the displays, whose publications follow the folders they show. */
export function useRefreshMedia() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['signage'] });
    return queryClient.invalidateQueries({ queryKey: mediaKeys.all });
  };
}

export const countOf = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export const factsOf = (item: MediaItem) =>
  [
    item.width && item.height ? `${item.width} × ${item.height}` : null,
    item.durationMs ? formatDuration(item.durationMs) : null,
    formatBytes(item.sizeBytes),
  ]
    .filter(Boolean)
    .join(' · ');

export const ROOT_LABEL = 'All media';
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

export type Library = ReturnType<typeof libraryOf>;

/** Lookups over the library. `null` stands for the top level. */
export function libraryOf({ items, folders }: MediaLibrary) {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const path = (id: string | null): MediaFolder[] => {
    const folder = id ? byId.get(id) : undefined;
    return folder ? [...path(folder.parentId), folder] : [];
  };
  const label = (id: string | null) =>
    path(id)
      .map((folder) => folder.name)
      .join(' / ') || ROOT_LABEL;
  const usesOf = (id: string | null) => (id ? (byId.get(id)?.uses ?? []) : []);
  return {
    items,
    folders,
    path,
    label,
    folder: (id: string | null) => (id ? byId.get(id) : undefined),
    inside: (id: string | null) => items.filter((item) => item.folderId === id),
    children: (id: string | null) => folders.filter((folder) => folder.parentId === id).sort(byName),
    /** Every folder with its path, in order. */
    places: () => folders.map((folder) => ({ id: folder.id, name: label(folder.id) })).sort(byName),
    usesOf,
    /** Whether a screen shows the item only because of its folder. */
    shownByFolder: (item: MediaItem) => item.kind === 'image' && usesOf(item.folderId).length > 0,
  };
}

export function useLibrary() {
  const query = useQuery(mediaQuery());
  const library = useMemo(() => libraryOf(query.data ?? { items: [], folders: [] }), [query.data]);
  return { query, library };
}

const USES: Record<MediaUse['kind'], { label: string; to: (id: string) => string }> = {
  scene: { label: 'Screen', to: signagePaths.scene },
  display: { label: 'Display', to: signagePaths.display },
  template: { label: 'Announcement template', to: () => signagePaths.content },
  post: { label: 'Website post', to: websitePaths.post },
  color: { label: 'Colour of the website', to: () => websitePaths.posts },
  announcement: { label: 'Announcement', to: () => signagePaths.announcements },
};
export const kindOfUse = (use: MediaUse) => USES[use.kind].label;
/** The page of what uses something; none when the person may not see it. */
export const pageOfUse = (use: MediaUse) => (use.name ? USES[use.kind].to(use.id) : null);
