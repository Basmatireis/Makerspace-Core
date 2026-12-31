import type {
  SignagePlayerCalendar,
  SignagePosterSceneKind,
  SignagePosterWidget,
} from '../../../../api/generated/models';
import { dayKey, dayKeyOf, wallTime, type WallTime } from '../dates';
import type { Clip } from '../timelapseModel';
import { isPrinting, type RenderData, type RenderMachine, type RenderOpenDay } from '../types';
import type { Language } from './posterText';

// What the poster shows right now: which scenes have content, light or dark, the open days and the calendar.

const DAY_MS = 86_400_000;

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Whether the poster is dark at the time of day; the dark hours may span midnight. */
export function isDark(
  widget: Pick<SignagePosterWidget, 'appearance' | 'darkFrom' | 'darkUntil'>,
  time: Pick<WallTime, 'hour' | 'minute'>,
): boolean {
  if (widget.appearance !== 'schedule') return widget.appearance === 'dark';
  const now = time.hour * 60 + time.minute;
  const from = minutesOf(widget.darkFrom);
  const until = minutesOf(widget.darkUntil);
  return from <= until ? now >= from && now < until : now >= from || now < until;
}

const happens = (day: RenderOpenDay) => day.status !== 'cancelled';

/** The open day that runs now, if any, and the ones that follow, soonest first. */
export function openDaysAt(openDays: readonly RenderOpenDay[], now: number) {
  const days = openDays.filter(happens).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  return {
    current: days.find((day) => Date.parse(day.startsAt) <= now && Date.parse(day.endsAt) > now) ?? null,
    upcoming: days.filter((day) => Date.parse(day.startsAt) > now),
  };
}

const isChosen = (widget: Pick<SignagePosterWidget, 'machineIds'>, machineId: string) =>
  widget.machineIds.length === 0 || widget.machineIds.includes(machineId);

/** Machines that print and whose camera can be shown. */
export function livePrinters(widget: Pick<SignagePosterWidget, 'machineIds'>, data: RenderData): RenderMachine[] {
  if (!data.liveAvailable) return [];
  return data.machines.filter(
    (machine) =>
      isPrinting(machine) && isChosen(widget, machine.machineId) && !data.unavailableCameras?.has(machine.machineId),
  );
}

export const MAX_LIVE_PRINTERS = 3;
/** The printers of one livestream scene: at most three; with more of them every visit shows the next ones. */
export function printersOnTurn(printers: readonly RenderMachine[], turn: number): RenderMachine[] {
  if (printers.length <= MAX_LIVE_PRINTERS) return [...printers];
  return Array.from({ length: MAX_LIVE_PRINTERS }, (_unused, i) => {
    return printers[(turn * MAX_LIVE_PRINTERS + i) % printers.length];
  });
}

/** The clips the poster alternates, newest first; a clip the player has not cached yet waits. */
export function posterClips(
  widget: Pick<SignagePosterWidget, 'machineIds' | 'timelapseCount' | 'timelapseMaxAgeDays'>,
  data: RenderData,
): Clip[] {
  const urlOf = data.timelapseUrl;
  if (!urlOf) return [];
  const oldest = widget.timelapseMaxAgeDays > 0 ? data.now - widget.timelapseMaxAgeDays * DAY_MS : -Infinity;
  return (data.timelapses ?? [])
    .filter((clip) => isChosen(widget, clip.machineId) && Date.parse(clip.endedAt) >= oldest)
    .sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt))
    .slice(0, widget.timelapseCount)
    .flatMap((clip) => {
      const src = urlOf(clip);
      return src ? [{ ...clip, src }] : [];
    });
}

export type PosterPhoto = { src: string; caption: SignagePosterWidget['photos'][number]['caption'] };
const NO_WORD = { de: '', en: '' };

/** The single photos, or in a draft the pictures its folder holds now; a publication lists those itself. */
export function posterPhotos(
  widget: Pick<SignagePosterWidget, 'photos' | 'photoFolderId'>,
  data: RenderData,
): PosterPhoto[] {
  const inFolder = widget.photoFolderId && data.folderImages?.(widget.photoFolderId);
  const photos = inFolder
    ? inFolder.map((mediaId) => ({ mediaId, caption: data.imageCaption?.(mediaId) ?? NO_WORD }))
    : widget.photos;
  return photos.flatMap(({ mediaId, caption }) => {
    const src = data.assetUrl(mediaId);
    return src ? [{ src, caption }] : [];
  });
}

/** Which kinds of scenes have something to show; the others are skipped. */
export function availableKinds(widget: SignagePosterWidget, data: RenderData): Record<SignagePosterSceneKind, boolean> {
  return {
    machines: true,
    live: livePrinters(widget, data).length > 0,
    photos: posterPhotos(widget, data).length > 0,
    calendar: Boolean(data.calendar),
    timelapse: posterClips(widget, data).length > 0,
  };
}

/**
 * Where the poster is in its sequence. `visit` counts every change and `turns` how often each kind of scene was on, so
 * the next drawing, clip or photos follow.
 */
export type Position = {
  /** Index in the widget's scenes; -1 while no scene has content. */
  index: number;
  visit: number;
  turn: number;
  turns: Partial<Record<SignagePosterSceneKind, number>>;
  tongue: Tongue;
};

/** The language of a poster that shows both, and what decides when it changes. */
type Tongue = {
  language: Language;
  /** Seconds of scenes since the language changed. */
  spoken: number;
  /** The same, but only within the current round. */
  spokenInRound: number;
  /** The language this round began in, and whether it changed since. */
  roundBegan: Language;
  changedInRound: boolean;
};

type Scenes = SignagePosterWidget['scenes'];
type Available = Record<SignagePosterSceneKind, boolean>;
type Sequence = { scenes: Scenes; languageSeconds: number };

const otherLanguage = (language: Language): Language => (language === 'de' ? 'en' : 'de');

/**
 * The language after a scene of `seconds`. It changes once it was on for `languageSeconds`. If it only did that, a
 * fixed sequence could show a scene in the same language for ever. So a round in which the language changed is followed
 * by one that begins in the other language than it did, and a round too short for a change stays in one language.
 */
function nextTongue(tongue: Tongue, seconds: number, languageSeconds: number, newRound: boolean): Tongue {
  const { language, roundBegan, changedInRound } = tongue;
  const spoken = tongue.spoken + seconds;
  const spokenInRound = tongue.spokenInRound + seconds;
  const due = changedInRound ? language === roundBegan : spoken >= languageSeconds;
  if (newRound) {
    const next = due ? otherLanguage(language) : language;
    return { language: next, spoken: due ? 0 : spoken, spokenInRound: 0, roundBegan: next, changedInRound: false };
  }
  if (spokenInRound < languageSeconds) return { ...tongue, spoken, spokenInRound };
  return { language: otherLanguage(language), spoken: 0, spokenInRound: 0, roundBegan, changedInRound: true };
}

function enter(scenes: Scenes, index: number, previous: Pick<Position, 'visit' | 'turns'>, tongue: Tongue): Position {
  const visit = previous.visit + 1;
  if (index === -1) return { index, visit, turn: 0, turns: previous.turns, tongue };
  const { kind } = scenes[index];
  const turn = previous.turns[kind] ?? 0;
  return { index, visit, turn, turns: { ...previous.turns, [kind]: turn + 1 }, tongue };
}

export const firstPosition = ({ scenes }: Sequence, available: Available): Position =>
  enter(
    scenes,
    scenes.findIndex((scene) => available[scene.kind]),
    { visit: -1, turns: {} },
    { language: 'de', spoken: 0, spokenInRound: 0, roundBegan: 'de', changedInRound: false },
  );

/** The next scene with content after `position`, which may be the same one again. */
export function nextPosition(
  { scenes, languageSeconds }: Sequence,
  available: Available,
  position: Position,
): Position {
  const seconds = position.index >= 0 && position.index < scenes.length ? scenes[position.index].seconds : 0;
  for (let step = 1; step <= scenes.length; step += 1) {
    const at = position.index + step;
    const index = at % scenes.length;
    if (available[scenes[index].kind])
      return enter(scenes, index, position, nextTongue(position.tongue, seconds, languageSeconds, at >= scenes.length));
  }
  return enter(scenes, -1, position, position.tongue);
}

export const languageOf = (widget: Pick<SignagePosterWidget, 'languages'>, position: Position): Language =>
  widget.languages === 'both' ? position.tongue.language : widget.languages;

export type PosterDay = {
  key: string;
  day: number;
  weekend: boolean;
  today: boolean;
  past: boolean;
  onBreak: boolean;
  /** German name as delivered; null on other days. */
  holiday: string | null;
  /** First start and last end of the day's open days. */
  open: { start: WallTime; end: WallTime } | null;
};
/** A break's name, written across the days it covers in one week (columns are 0 to 6). */
export type BreakLabel = { name: string; week: number; firstColumn: number; lastColumn: number };
export type PosterCalendar = { days: PosterDay[]; breaks: BreakLabel[] };

export const CALENDAR_WEEKS = 4;
/** A break's name needs a few columns to be readable. */
const MIN_LABEL_COLUMNS = 4;

/** Four weeks from this week's Monday. */
export function posterCalendar(
  calendar: SignagePlayerCalendar | null | undefined,
  now: number,
  timeZone: string | undefined,
): PosterCalendar {
  const today = wallTime(now, timeZone);
  const todayKey = dayKeyOf(today);
  const monday = Date.UTC(today.year, today.month, today.day) - ((today.weekday + 6) % 7) * DAY_MS;
  const breaks = calendar?.breaks ?? [];
  const openDays = (calendar?.openDays ?? []).filter(happens).map((day) => ({
    start: wallTime(day.startsAt, timeZone),
    end: wallTime(day.endsAt, timeZone),
    startsAt: Date.parse(day.startsAt),
    endsAt: Date.parse(day.endsAt),
  }));
  const days = Array.from({ length: CALENDAR_WEEKS * 7 }, (_unused, index): PosterDay => {
    const date = new Date(monday + index * DAY_MS);
    const key = dayKey(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const open = openDays.filter((day) => dayKeyOf(day.start) === key);
    const first = open.reduce((a, b) => (b.startsAt < a.startsAt ? b : a), open[0]);
    const last = open.reduce((a, b) => (b.endsAt > a.endsAt ? b : a), open[0]);
    return {
      key,
      day: date.getUTCDate(),
      weekend: index % 7 >= 5,
      today: key === todayKey,
      past: key < todayKey || (key === todayKey && open.length > 0 && last.endsAt <= now),
      onBreak: breaks.some((item) => key >= item.startsOn && key <= item.endsOn),
      holiday: calendar?.holidays.find((holiday) => holiday.date === key)?.name ?? null,
      open: open.length > 0 ? { start: first.start, end: last.end } : null,
    };
  });
  return {
    days,
    breaks: breaks.flatMap((item) => {
      // The week the break covers best; the first one of equals.
      let best: BreakLabel | null = null;
      for (let week = 0; week < CALENDAR_WEEKS; week += 1) {
        const covered = days
          .slice(week * 7, week * 7 + 7)
          .flatMap((day, column) => (day.key >= item.startsOn && day.key <= item.endsOn ? [column] : []));
        if (covered.length < MIN_LABEL_COLUMNS) continue;
        const label = { name: item.name, week, firstColumn: covered[0], lastColumn: covered[covered.length - 1] };
        if (!best || covered.length > best.lastColumn - best.firstColumn + 1) best = label;
      }
      return best ? [best] : [];
    }),
  };
}
