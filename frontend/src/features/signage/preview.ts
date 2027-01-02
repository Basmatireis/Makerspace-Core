import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { getDownloadSignageTimelapseUrl } from '../../api/generated/signage/signage';
import type { MediaItem, SignagePlayerCalendar } from '../../api/generated/models';
import type { RenderAnnouncement, RenderData, RenderMachine, RenderTodo } from './render/types';
import { publicConfigurationOptions } from '../branding/branding';
import type { PosterBrand } from './poster';
import { mediaContentUrl, mediaQuery } from '../media/library';
import { calendarQuery, machinesQuery } from './queries';

// Data for the admin previews (editor canvas, thumbnails, scene list preview). Machine states and announcements are
// simulated (the editor lets people check fallbacks by picking a "Preview as" situation); open days, events and the
// calendar block are the real upcoming public ones, so an empty calendar shows the widgets' normal empty text. Timelapse
// clips need a display's live selection: they appear in the display preview (publishedView.ts), not in the editor.

export type PreviewPresetId = 'idle' | 'first' | 'all' | 'camera' | 'stale' | 'announcement';
export const PREVIEW_PRESETS: { id: PreviewPresetId; label: string }[] = [
  { id: 'idle', label: 'Idle' },
  { id: 'first', label: 'One machine printing' },
  { id: 'all', label: 'All machines printing' },
  { id: 'camera', label: 'Camera unavailable' },
  { id: 'stale', label: 'Live data stale' },
  { id: 'announcement', label: 'Announcement active' },
];

/** A timelapse clip for staff previews; content-addressed by the video's digest like assets. */
export const timelapseContentUrl = (runId: string, sha256: string) =>
  getDownloadSignageTimelapseUrl(runId, { v: sha256 });

/** The makerspace time zone from the public configuration (same zone the server renders announcements in). */
export function useMakerspaceTimeZone(): string {
  return useQuery(publicConfigurationOptions()).data.timeZone;
}

/** Name and colours of the makerspace, which a new poster starts with. */
export function usePosterBrand(): PosterBrand {
  const { identity, colors } = useQuery(publicConfigurationOptions()).data;
  return { name: identity.displayName, colors };
}

export type MachineOption = { id: string; name: string; hasCamera: boolean };

/** Machines for pickers and previews, from the signage endpoint (any signage permission suffices). */
export function useMachineOptions(): { machines: MachineOption[]; known: boolean } {
  const user = useCurrentUser();
  const canRead = [PermissionId.signageread, PermissionId.signagemanage, PermissionId.signagecontentmanage].some(
    (permission) => hasPermission(user, permission),
  );
  const query = useQuery(machinesQuery(canRead));
  // Stable identity: the machine list feeds the rule-name and preview-data memos.
  const machines = useMemo(
    () =>
      (query.data?.items ?? []).map((machine) => ({
        id: machine.id,
        name: machine.name,
        hasCamera: machine.hasCamera,
      })),
    [query.data],
  );
  return { machines, known: canRead && query.isSuccess };
}

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export type PreviewInput = {
  preset: PreviewPresetId;
  now: number;
  machines: MachineOption[];
  /** Machines the scene mentions; they appear even when the person cannot list machines. */
  referencedMachineIds?: readonly string[];
  /** Known digests turn asset URLs into cacheable, content-addressed ones; names register custom fonts. */
  assets?: readonly Pick<MediaItem, 'id' | 'sha256' | 'name' | 'kind' | 'folderId' | 'caption'>[];
  /** The real upcoming public open days and events. */
  openDays?: RenderData['openDays'];
  events?: RenderData['events'];
  /** The calendar block with every category. */
  calendar?: SignagePlayerCalendar | null;
  still?: boolean;
};

/** To-dos for the workshop screen; a preview never shows the real ones. */
function sampleTodos(now: number): RenderTodo[] {
  const inDays = (days: number) => new Date(now + days * 86_400_000).toISOString().slice(0, 10);
  return [
    { title: 'Vacuum the floor', dueOn: inDays(-2) },
    { title: 'Take out the rubbish', dueOn: inDays(0), taken: true },
    { title: 'Tidy the soldering desk', dueOn: inDays(5) },
    { title: 'Sort the filament scraps' },
  ].map((todo, index) => ({ taken: false, ...todo, id: `sample-${index}` }));
}

export function buildPreviewData({
  preset,
  now,
  machines,
  referencedMachineIds = [],
  assets = [],
  openDays = [],
  events = [],
  calendar = null,
  still,
}: PreviewInput): RenderData {
  const ids = [...new Set([...machines.map((machine) => machine.id), ...referencedMachineIds])];
  const names = Object.fromEntries(machines.map((machine) => [machine.id, machine.name]));
  const printing = preset === 'all' ? ids : preset === 'idle' || preset === 'announcement' ? [] : ids.slice(0, 1);
  const states: RenderMachine[] = ids.map((id, index) => {
    const busy = printing.includes(id);
    return {
      machineId: id,
      name: names[id] ?? 'Machine',
      state: busy ? 'printing' : 'idle',
      progressPercent: busy ? 62 - index * 17 : null,
      remainingMinutes: busy ? 38 + index * 20 : null,
      stale: false,
    };
  });
  const digests = new Map(assets.map((asset) => [asset.id, asset.sha256]));
  const assetNames = new Map(assets.map((asset) => [asset.id, asset.name]));
  let announcements: RenderAnnouncement[] = [];
  if (preset === 'announcement') {
    announcements = [
      {
        id: 'sample',
        templateId: null,
        tone: 'warning',
        title: 'Closed today',
        body: 'We are back tomorrow.',
        startsAt: now,
      },
    ];
  }
  return {
    now,
    liveAvailable: preset !== 'stale',
    machines: states,
    // A machine without a camera never shows one; the "camera unavailable" situation drops the first machine's.
    unavailableCameras: new Set([
      ...machines.filter((machine) => !machine.hasCamera).map((machine) => machine.id),
      ...(preset === 'camera' ? ids.slice(0, 1) : []),
    ]),
    announcements,
    openDays,
    events,
    calendar,
    todos: sampleTodos(now),
    assetUrl: (assetId) => mediaContentUrl(assetId, digests.get(assetId)),
    folderImages: (folderId) =>
      assets.filter((asset) => asset.folderId === folderId && asset.kind === 'image').map((asset) => asset.id),
    imageCaption: (assetId) => assets.find((asset) => asset.id === assetId)?.caption ?? null,
    assetName: (assetId) => assetNames.get(assetId) ?? null,
    still,
  };
}

/** Render data for previews, with machines from the API (when the person may read them). */
export function usePreviewData(
  preset: PreviewPresetId,
  options: { now: number; referencedMachineIds?: readonly string[]; still?: boolean },
): RenderData {
  const { machines } = useMachineOptions();
  const assets = useQuery(mediaQuery()).data?.items;
  const user = useCurrentUser();
  const canRead = [PermissionId.signageread, PermissionId.signagemanage, PermissionId.signagecontentmanage].some(
    (permission) => hasPermission(user, permission),
  );
  const calendar = useQuery(calendarQuery(canRead)).data;
  const { now, referencedMachineIds, still } = options;
  const referenced = referencedMachineIds?.join(',') ?? '';
  // Rebuilt only when an input changes: the preview data is handed to the renderer, which re-renders on a new object.
  return useMemo(
    () =>
      buildPreviewData({
        preset,
        now,
        machines,
        referencedMachineIds: referenced ? referenced.split(',') : [],
        assets,
        openDays: calendar?.openDays,
        events: calendar?.events,
        calendar: calendar?.calendar,
        still,
      }),
    [preset, now, machines, referenced, assets, calendar, still],
  );
}
