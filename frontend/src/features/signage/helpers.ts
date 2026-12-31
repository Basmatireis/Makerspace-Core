import { ApiError } from '../../api/http-client';
import { signagePaths } from './paths';
import type { SignageAspectRatio } from '../../api/generated/models';
import { aspectLabel, orientationOf, reduceRatio, sameRatio } from './render/aspect';
import { cssString } from './render/style';

export { aspectLabel, orientationOf, reduceRatio, sameRatio };

/** The address staff open on a screen to start the player: this app's origin plus the player path. */
export const playerAddress = () => `${window.location.origin}${signagePaths.player}`;

export function formatBytes(bytes: number): string {
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(1)} GB`;
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} kB`;
}

export function formatLoop(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

export function formatDuration(milliseconds: number): string {
  return formatLoop(Math.max(1, Math.round(milliseconds / 1000)));
}

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export const pluralize = (count: number, singular: string, plural = `${singular}s`) =>
  `${count} ${count === 1 ? singular : plural}`;

export function errorMessage(error: unknown, fallback = 'The request failed. Try again.'): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

type ErrorBody = { code?: string; details?: { references?: unknown } };
const bodyOf = (error: unknown): ErrorBody | undefined =>
  error instanceof ApiError ? (error.data as ErrorBody | undefined) : undefined;

/** A write quoted an outdated `expectedVersion`: somebody else changed the entity. */
export const isStaleWrite = (error: unknown) =>
  error instanceof ApiError && error.status === 409 && bodyOf(error)?.code === 'stale_write';

/** Displays share their names with all managed devices, revoked ones included; another one has this name. */
export const isNameTaken = (error: unknown) =>
  error instanceof ApiError && error.status === 409 && bodyOf(error)?.code === 'managed_device_name_taken';
export const NAME_TAKEN =
  'Another display or device already has this name, perhaps a revoked one. Choose another name, or see Settings › Devices & sessions › Managed devices.';

export type SignageReference = { kind: string; id: string; name: string };

/** The references that block a delete (409 `signage_in_use`), or null for any other error. */
export function inUseReferences(error: unknown): SignageReference[] | null {
  if (!(error instanceof ApiError) || error.status !== 409 || bodyOf(error)?.code !== 'signage_in_use') return null;
  const raw = bodyOf(error)?.details?.references;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): SignageReference[] => {
    const entry = item as Partial<SignageReference> | null;
    return entry && typeof entry.id === 'string' && typeof entry.name === 'string'
      ? [{ kind: String(entry.kind ?? ''), id: entry.id, name: entry.name }]
      : [];
  });
}

/** Where a reference of a blocked delete points to, if the admin UI has a page for it. */
export function referenceHref(reference: SignageReference): string | null {
  switch (reference.kind) {
    case 'scene':
      return `/signage/scenes/${encodeURIComponent(reference.id)}`;
    case 'rule':
    case 'display':
      return `/signage/displays/${encodeURIComponent(reference.id)}`;
    case 'group':
      return signagePaths.group(reference.id);
    case 'announcement':
      return '/signage/announcements';
    default:
      return null;
  }
}

export const referenceLabel = (reference: SignageReference) =>
  (
    ({
      scene: 'Scene',
      rule: 'Display rule',
      display: 'Display (default scenes)',
      group: 'Group',
      announcement: 'Announcement',
    }) as Record<string, string>
  )[reference.kind] ?? reference.kind;

/** "just now", "5 min ago", "2 h ago", "1 day ago", "3 days ago". */
export function relativeTime(iso: string, nowMs: number): string {
  const seconds = Math.max(0, Math.round((nowMs - Date.parse(iso)) / 1000));
  if (seconds < 45) return 'just now';
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`;
  return `${pluralize(Math.round(seconds / 86_400), 'day')} ago`;
}

/** "Mon 21 Oct, 14:30" in the viewer's zone, for announcement windows. */
export const formatMoment = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const PENDING_KIND: Record<string, string> = {
  display: 'Display settings',
  rule: 'Rule',
  scene: 'Scene',
  asset: 'Media',
};
const PENDING_CHANGE: Record<string, string> = { added: 'added', modified: 'edited', removed: 'removed' };
/** "Scene “Print live” edited". */
export const describePendingChange = (change: { kind: string; name: string; change: string }) =>
  `${PENDING_KIND[change.kind] ?? change.kind}${change.name ? ` “${change.name}”` : ''} ${PENDING_CHANGE[change.change] ?? change.change}`;

export type AspectPreset = { ratio: SignageAspectRatio; label: string };
/** The aspect ratios offered in the UI; the first is the default. Anything else is entered as a custom `W:H`. */
export const ASPECT_PRESETS: AspectPreset[] = [
  { ratio: { width: 16, height: 9 }, label: '16:9 (landscape)' },
  { ratio: { width: 9, height: 16 }, label: '9:16 (portrait)' },
  { ratio: { width: 21, height: 9 }, label: '21:9 (ultrawide)' },
  { ratio: { width: 32, height: 9 }, label: '32:9 (super ultrawide)' },
  { ratio: { width: 4, height: 3 }, label: '4:3 (landscape)' },
  { ratio: { width: 3, height: 4 }, label: '3:4 (portrait)' },
];

/**
 * Parses a custom ratio typed as `W:H`, `W/H` or `WxH` (so a pixel size like 1920x1080 works too) and reduces it.
 * Both parts must be integers from 1 to 100 after reduction; anything else is null.
 */
export function parseAspectRatio(text: string): SignageAspectRatio | null {
  const match = /^\s*(\d{1,5})\s*[:x×/]\s*(\d{1,5})\s*$/i.exec(text);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (width < 1 || height < 1) return null;
  const reduced = reduceRatio({ width, height });
  return reduced.width > 100 || reduced.height > 100 ? null : reduced;
}

/** The CSS line that uses an uploaded font by its name in a widget's CSS. */
export const fontCss = (name: string) => `font-family: ${cssString(name)};`;
