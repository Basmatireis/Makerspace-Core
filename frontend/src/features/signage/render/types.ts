import type { ReactNode } from 'react';
import type {
  SignagePlayerCalendar,
  SignagePlayerTimelapse,
  SignagePlayerTodo,
  SignagePosterText,
  SignageScene,
  SignageTone,
} from '../../../api/generated/models';
import type { RichTextFormat } from './escape';

// Data contract of the shared scene renderer. The renderer is plain React and plain CSS: no Carbon, no TanStack Query
// and no imports from src/app, because the separate player app imports it too. Widgets get everything through props.

/** A scene as the renderer needs it: its shape, background, theme, font and blocks (array order = stacking order). */
export type RenderScene = Pick<
  SignageScene,
  'aspectRatio' | 'backgroundColor' | 'backgroundAssetId' | 'backgroundFit' | 'backgroundDim' | 'theme' | 'blocks'
> & {
  /** The scene font; absent means sans-serif. */
  fontFamily?: SignageScene['fontFamily'];
  fontAssetId?: string | null;
};

export type MachineState = 'idle' | 'preparing' | 'printing' | 'paused' | 'finished' | 'failed' | 'unknown';

export type RenderMachine = {
  machineId: string;
  name: string;
  state: MachineState;
  progressPercent: number | null;
  remainingMinutes: number | null;
  /** True when the status is older than the live-data TTL; the widget then shows "Status unknown". */
  stale: boolean;
  /** In maintenance or out of order; absent counts as usable. */
  outOfService?: boolean;
};

/** A machine counts as printing while a job is prepared, running or paused. */
export const isPrinting = (machine: Pick<RenderMachine, 'state' | 'stale'>) =>
  !machine.stale && (machine.state === 'preparing' || machine.state === 'printing' || machine.state === 'paused');

/** An announcement already rendered to text (see engine/announcements.ts or the live response). */
export type RenderAnnouncement = {
  id: string;
  /** Null for an announcement without a template (docs/announcements.md); it matches every filter. */
  templateId: string | null;
  /** How it lies over a scene that has no place for it; absent for one from a template, which needs its widget. */
  showAs?: 'banner' | 'card' | 'full' | null;
  tone: SignageTone;
  title: string;
  /** The English texts, for a screen that does not alternate; `title` and `body` are in the language on turn. */
  titleEn?: string | null;
  bodyEn?: string | null;
  /** Placeholder values are already escaped for `bodyFormat`. */
  body: string;
  /** Absent means plain. */
  bodyFormat?: RichTextFormat;
  bodyCss?: string;
  /** Own background colour (`#rrggbb`) and the text colour derived from it; null or absent is the tone's colour. */
  color?: string | null;
  textColor?: string | null;
  /** Background image URL, tinted with the colour (or the tone's) at 70 %. Absent or null is none. */
  imageUrl?: string | null;
  startsAt: number;
};

/** `competencies` holds the public labels of the planned support; data cached by an older player may lack it. */
export type RenderOpenDay = { startsAt: string; endsAt: string; status: string; competencies?: readonly string[] };
export type RenderEvent = { title: string; startsAt: string; endsAt?: string | null; location: string | null };

/** A timelapse clip of a finished print, as the live data lists it (newest first). */
export type RenderTimelapse = Pick<
  SignagePlayerTimelapse,
  'runId' | 'machineId' | 'machineName' | 'endedAt' | 'printSeconds' | 'sha256' | 'url'
>;

/** A to-do of the whole makerspace; one just ticked off still comes along for a moment. */
export type RenderTodo = SignagePlayerTodo;

export type RenderData = {
  /** Epoch milliseconds; drives clocks, slideshows, rotation. */
  now: number;
  /** False when live data is unavailable: machine status shows "Status unknown" and cameras fall back. */
  liveAvailable: boolean;
  machines: readonly RenderMachine[];
  /** Machines whose camera cannot be reached; their camera widgets show the configured fallback. */
  unavailableCameras?: ReadonlySet<string>;
  announcements: readonly RenderAnnouncement[];
  openDays: readonly RenderOpenDay[];
  events: readonly RenderEvent[];
  /** Data of the calendar widget; null or absent renders the grid without entries. */
  calendar?: SignagePlayerCalendar | null;
  /** Clips for timelapse widgets; null or absent shows only the widget's style box. */
  timelapses?: readonly RenderTimelapse[] | null;
  /** To-dos for the workshop screen, soonest first. */
  todos?: readonly RenderTodo[] | null;
  /** The URL a clip plays from; null skips the clip (the player has not cached it yet). Absent plays nothing. */
  timelapseUrl?: (clip: RenderTimelapse) => string | null;
  /** Asset id to URL; null when the asset is unknown (it renders as a placeholder). */
  assetUrl: (assetId: string) => string | null;
  /** The images of a media folder, for a slideshow or poster in a draft; a publication lists them itself. */
  folderImages?: (folderId: string) => string[];
  /** The caption of a folder's image, for a poster in a draft; a publication lists them itself. */
  imageCaption?: (assetId: string) => SignagePosterText | null;
  /** Asset id to name; fonts are registered under their asset name, so CSS can use it as `font-family`. */
  assetName?: (assetId: string) => string | null;
  /** The live picture of a machine's camera (the player's camera source); null keeps the neutral frame. */
  cameraView?: (machine: RenderMachine) => ReactNode;
  /** Overrides the camera widget's own "several machines print" setting when a rule decided it. */
  multiMode?: 'split' | 'alternate' | null;
  alternateSeconds?: number;
  /** IANA time zone for clocks and dates; defaults to the device's. */
  timeZone?: string;
  /** Thumbnails: videos and slideshows stay still. */
  still?: boolean;
};
