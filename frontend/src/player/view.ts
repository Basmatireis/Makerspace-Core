import type {
  SignagePlayerLive,
  SignagePlayerManifest,
  SignagePlayerRuleNotice,
  SignagePlayerScene,
  SignageTransition,
} from '../api/generated/models';
import {
  sceneListPosition,
  resolvePlayback,
  type PlaybackResult,
  type PlaybackRule,
} from '../features/signage/engine/playback';
import {
  isPrinting,
  type RenderAnnouncement,
  type RenderData,
  type RenderMachine,
  type RenderTimelapse,
} from '../features/signage/render/types';
import { overlayOf, spokenText } from '../features/signage/render/overlay';
import type { CameraSource } from './camera';

// Decides what is on screen: the shared engine picks the winning rule, the player adds the minimum display time
// (hysteresis) and resolves scene lists. Pure functions; the runtime owns the clock and the held state.

/** Live data older than this counts as unavailable (the engine's `live_data_unavailable` rule and "Status unknown"). */
export const LIVE_TTL_MS = 60_000;

/** The rule that currently holds the screen. */
export type Hold = {
  ruleId: string;
  position: number | null;
  since: number;
  minSeconds: number;
  result: PlaybackResult;
};

/**
 * Applies the minimum display time: a rule that took the screen keeps it for `minSeconds` unless a rule of higher
 * priority (smaller position; the default scenes rank last) matches. Afterwards the engine's result is followed.
 */
export function holdResult(
  previous: Hold | null,
  next: PlaybackResult,
  now: number,
): { hold: Hold; result: PlaybackResult } {
  const adopt = () => ({
    hold: { ruleId: next.ruleId, position: next.rulePosition, since: now, minSeconds: next.minSeconds, result: next },
    result: next,
  });
  if (!previous) return adopt();
  if (previous.ruleId === next.ruleId)
    return { hold: { ...previous, minSeconds: next.minSeconds, result: next }, result: next };
  if (now - previous.since >= previous.minSeconds * 1000) return adopt();
  if ((next.rulePosition ?? Infinity) < (previous.position ?? Infinity)) return adopt();
  return { hold: previous, result: previous.result };
}

/** Live data as the player keeps it between polls. */
export type LiveSnapshot = Pick<
  SignagePlayerLive,
  'machines' | 'announcements' | 'openDays' | 'events' | 'calendar' | 'timelapses' | 'todos' | 'streams'
> & { ruleNotices?: SignagePlayerRuleNotice[] } & {
  /** Server clock minus device clock in milliseconds, so announcement windows follow the server. */
  skewMs: number;
};

export type PlayerView = {
  scene: SignagePlayerScene | null;
  data: RenderData;
  transition: SignageTransition;
  /** Changes when another scene takes over, so the screen can fade. */
  sceneKey: string;
  /** Notices of notification rules in force at the server's time; they hide at their end even when polls fail. */
  ruleNotices: SignagePlayerRuleNotice[];
  /** Announcements that lie over the scene. */
  overlay: RenderAnnouncement[];
  ruleId: string;
  sceneId: string | null;
};

export type ViewInput = {
  manifest: SignagePlayerManifest;
  live: LiveSnapshot | null;
  /** Epoch ms of the last successful live poll; null when there was none. */
  lastLiveAt: number | null;
  now: number;
  hold: Hold | null;
  camera: CameraSource;
  assetUrl: (assetId: string) => string | null;
  /** Asset names, so fonts are registered under the name CSS uses. */
  assetName?: (assetId: string) => string | null;
  /** Where a timelapse clip plays from; null while it is not cached. Defaults to the clip's own URL (network). */
  timelapseUrl?: (clip: RenderTimelapse) => string | null;
};

export const liveAvailable = (lastLiveAt: number | null, now: number) =>
  lastLiveAt !== null && now - lastLiveAt <= LIVE_TTL_MS;

export function resolveView(input: ViewInput): { view: PlayerView; hold: Hold } {
  const { manifest, live, lastLiveAt, now, camera } = input;
  const available = liveAvailable(lastLiveAt, now);
  const serverNow = now + (live?.skewMs ?? 0);
  const machines: RenderMachine[] = (live?.machines ?? []).map((machine) => ({
    machineId: machine.machineId,
    name: machine.name,
    state: machine.state,
    progressPercent: machine.progressPercent,
    remainingMinutes: machine.remainingMinutes,
    stale: machine.stale,
    outOfService: machine.outOfService,
  }));
  // Announcements stay until their end, also when live data went stale (the server decides about open-ended ones on the next poll).
  const announcements: RenderAnnouncement[] = (live?.announcements ?? [])
    .filter((item) => item.endsAt === null || Date.parse(item.endsAt) > serverNow)
    .map((item) => ({
      id: item.id,
      templateId: item.templateId,
      tone: item.tone,
      // Announcements restored from an older cache came from a template.
      showAs: item.showAs ?? null,
      ...spokenText(item, serverNow),
      titleEn: item.titleEn,
      bodyEn: item.bodyEn,
      // Announcements restored from an older cache have no format.
      bodyFormat: item.bodyFormat ?? 'plain',
      bodyCss: item.bodyCss ?? '',
      // Announcements restored from an older cache have no look.
      color: item.color ?? null,
      textColor: item.textColor ?? null,
      imageUrl: item.image?.url ?? null,
      startsAt: Date.parse(item.startsAt),
    }));
  const engineResult = resolvePlayback(manifest.defaultScenes, manifest.rules as PlaybackRule[], {
    now: new Date(now),
    printingMachineIds: available ? machines.filter(isPrinting).map((machine) => machine.machineId) : [],
    activeAnnouncementTemplateIds: announcements.map((item) => item.templateId),
    liveDataAvailable: available,
  });
  const { hold, result } = holdResult(input.hold, engineResult, now);

  let scene: SignagePlayerScene | null = null;
  let transition: SignageTransition = 'cut';
  let sceneKey = result.ruleId;
  // Items whose scene is missing from the manifest are skipped.
  const items = result.scenes.filter((item) => manifest.scenes.some((entry) => entry.id === item.sceneId));
  const current = sceneListPosition(items, (now - hold.since) / 1000);
  if (current) {
    scene = manifest.scenes.find((item) => item.id === current.item.sceneId) ?? null;
    transition = current.item.transition;
    sceneKey = `${result.ruleId}:${current.index}`;
  }
  const data: RenderData = {
    now,
    liveAvailable: available,
    machines,
    unavailableCameras: new Set(
      machines.filter((machine) => !camera.hasStream(machine.machineId)).map((machine) => machine.machineId),
    ),
    announcements,
    openDays: live?.openDays ?? [],
    events: live?.events ?? [],
    calendar: live?.calendar ?? null,
    timelapses: live?.timelapses ?? null,
    todos: live?.todos,
    timelapseUrl: input.timelapseUrl ?? ((clip) => clip.url),
    assetUrl: input.assetUrl,
    assetName: input.assetName,
    multiMode: result.multiMode,
    alternateSeconds: result.alternateSeconds,
    cameraView: (machine) => camera.view(machine),
  };
  const ruleNotices = (live?.ruleNotices ?? []).filter(
    (item) => Date.parse(item.startsAt) <= serverNow && Date.parse(item.endsAt) > serverNow,
  );
  return {
    view: {
      scene,
      data,
      transition,
      sceneKey,
      ruleNotices,
      overlay: overlayOf(scene, announcements, serverNow),
      ruleId: result.ruleId,
      sceneId: scene?.id ?? null,
    },
    hold,
  };
}
