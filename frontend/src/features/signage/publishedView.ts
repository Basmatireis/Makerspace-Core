import type {
  SignageDisplayPreview,
  SignageRule,
  SignagePlayerManifest,
  SignagePlayerScene,
  SignageTransition,
} from '../../api/generated/models';
import { mediaContentUrl } from '../media/library';
import { timelapseContentUrl } from './preview';
import {
  sceneListPosition,
  resolvePlayback,
  type Names,
  type PlaybackResult,
  type PlaybackRule,
} from './engine/playback';
import { overlayOf, spokenText } from './render/overlay';
import { isPrinting, type RenderAnnouncement, type RenderData, type RenderMachine } from './render/types';

/** What a display runs right now according to its latest publication, live machine states and active announcements. */
export type PublishedView = {
  manifest: SignagePlayerManifest;
  result: PlaybackResult;
  /** Scene on screen now (the current item of the winning scene list). */
  scene: SignagePlayerScene | null;
  transition: SignageTransition;
  /** Changes when another list item takes over, so a fade can restart. */
  itemKey: string;
  secondsLeft: number | null;
  data: RenderData;
  /** Announcements that lie over the scene. */
  overlay: RenderAnnouncement[];
};

export type PublishedOptions = {
  now: number;
  timeZone: string;
  names?: Names;
};

export function renderMachinesOf(preview: SignageDisplayPreview): RenderMachine[] {
  return preview.live.machines.map((machine) => ({
    machineId: machine.machineId,
    name: machine.name,
    state: machine.state,
    progressPercent: machine.progressPercent,
    remainingMinutes: machine.remainingMinutes,
    stale: machine.stale,
    outOfService: machine.outOfService,
  }));
}

/** Runs the shared playback engine on the published manifest; null before the first publication. */
export function resolvePublished(preview: SignageDisplayPreview, options: PublishedOptions): PublishedView | null {
  const manifest = preview.manifest;
  if (!manifest) return null;
  const { now, timeZone, names } = options;
  const machines = renderMachinesOf(preview);
  const announcements: RenderAnnouncement[] = [
    ...preview.live.announcements.map((item) => ({
      id: item.id,
      templateId: item.templateId,
      tone: item.tone,
      showAs: item.showAs,
      ...spokenText(item, now),
      titleEn: item.titleEn,
      bodyEn: item.bodyEn,
      bodyFormat: item.bodyFormat,
      bodyCss: item.bodyCss,
      color: item.color,
      textColor: item.textColor,
      // The preview payload carries the player's asset path; staff read assets by their own, content-addressed one.
      imageUrl: item.image ? mediaContentUrl(item.image.assetId, item.image.sha256) : null,
      startsAt: Date.parse(item.startsAt),
    })),
  ];
  const digests = new Map(manifest.assets.map((asset) => [asset.id, asset.sha256]));
  const assetNames = new Map(manifest.assets.map((asset) => [asset.id, asset.name]));
  const result = resolvePlayback(
    manifest.defaultScenes,
    manifest.rules as PlaybackRule[],
    {
      now: new Date(now),
      printingMachineIds: machines.filter(isPrinting).map((machine) => machine.machineId),
      activeAnnouncementTemplateIds: announcements.map((item) => item.templateId),
      liveDataAvailable: true,
    },
    names,
  );
  const data: RenderData = {
    now,
    liveAvailable: true,
    machines,
    announcements,
    openDays: preview.live.openDays,
    events: preview.live.events,
    calendar: preview.live.calendar,
    timelapses: preview.live.timelapses,
    todos: preview.live.todos,
    timelapseUrl: (clip) => timelapseContentUrl(clip.runId, clip.sha256),
    timeZone,
    multiMode: result.multiMode,
    alternateSeconds: result.alternateSeconds,
    assetUrl: (assetId) => (digests.has(assetId) ? mediaContentUrl(assetId, digests.get(assetId)) : null),
    assetName: (assetId) => assetNames.get(assetId) ?? null,
  };
  let scene: SignagePlayerScene | null = null;
  let transition: SignageTransition = 'cut';
  let itemKey = result.ruleId;
  let secondsLeft: number | null = null;
  // Items whose scene is missing from the manifest are skipped.
  const items = result.scenes.filter((item) => manifest.scenes.some((entry) => entry.id === item.sceneId));
  const current = sceneListPosition(items, now / 1000);
  if (current) {
    scene = manifest.scenes.find((item) => item.id === current.item.sceneId) ?? null;
    transition = current.item.transition;
    itemKey = `${result.ruleId}-${current.index}`;
    // A single scene never changes, so there is no countdown.
    secondsLeft = items.length > 1 ? current.secondsLeft : null;
  }
  return {
    manifest,
    result,
    scene,
    transition,
    itemKey,
    secondsLeft,
    data,
    overlay: overlayOf(scene, announcements, now),
  };
}

/** An admin rule in the shape the engine reads (the API calls the condition `conditionKind`). */
export const toPlaybackRule = (rule: SignageRule): PlaybackRule => ({
  id: rule.id,
  enabled: rule.enabled,
  kind: rule.conditionKind,
  weekdays: rule.weekdays,
  timeFrom: rule.timeFrom,
  timeTo: rule.timeTo,
  machineIds: rule.machineIds,
  machineMatch: rule.machineMatch,
  announcementTemplateIds: rule.announcementTemplateIds,
  scenes: rule.scenes,
  minSeconds: rule.minSeconds,
  multiMode: rule.multiMode,
  alternateSeconds: rule.alternateSeconds,
});
