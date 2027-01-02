import type {
  SignagePosterDrawing,
  SignagePosterSceneKind,
  SignagePosterText,
  SignagePosterTexts,
  SignagePosterWidget,
} from '../../api/generated/models';

// Defaults, labels and validation of the poster widget; the validation mirrors backend/internal/signage/poster.go.

export const POSTER_LIMITS = {
  name: 40,
  text: 80,
  titleLines: 3,
  scenes: 12,
  minSeconds: 5,
  maxSeconds: 300,
  minLanguageSeconds: 10,
  maxLanguageSeconds: 600,
  photos: 20,
  machines: 20,
  timelapseCount: 20,
  timelapseMaxAgeDays: 365,
  url: 500,
} as const;

export const POSTER_SCENE_LABELS: Record<SignagePosterSceneKind, string> = {
  machines: 'Drawn machines',
  live: 'Livestream',
  photos: 'Project photos',
  calendar: 'Calendar',
  timelapse: 'Timelapse',
};
export const POSTER_DRAWING_LABELS: Record<SignagePosterDrawing, string> = {
  printer: '3D printer',
  embroidery: 'Embroidery machine',
  laser: 'Laser cutter',
  scanner: '3D scanner',
  mill: 'CNC mill',
  repair_stand: 'Bicycle repair stand',
};
export const POSTER_DRAWINGS = Object.keys(POSTER_DRAWING_LABELS) as SignagePosterDrawing[];

type TextField = { key: keyof SignagePosterTexts; label: string; lines: number };
export const POSTER_TEXT_FIELDS: readonly TextField[] = [
  { key: 'closedHeadline', label: 'Headline', lines: POSTER_LIMITS.titleLines },
  { key: 'openHeadline', label: 'Headline during open days', lines: POSTER_LIMITS.titleLines },
  { key: 'subline', label: 'Line below the machines', lines: 1 },
  { key: 'photosIntro', label: 'Line above the photo word', lines: 1 },
  { key: 'timelapseTitle', label: 'Timelapse title', lines: POSTER_LIMITS.titleLines },
  { key: 'calendarTitle', label: 'Calendar title', lines: 1 },
];

/** Name and colours of the makerspace, which a new poster starts with. */
export type PosterBrand = { name: string; colors: SignagePosterWidget['colors'] };

export const NEUTRAL_BRAND: PosterBrand = {
  name: 'Makerspace',
  colors: { primary: '#534ea6', secondary: '#e87724', accent: '#ffbf00' },
};

const DEFAULT_TEXTS: SignagePosterTexts = {
  closedHeadline: { de: 'Einfach\nmal\nmachen.', en: 'Just\nstart\nmaking.' },
  openHeadline: { de: 'Komm\neinfach\nrein.', en: 'Come\nright\nin.' },
  subline: { de: 'Offene Werkstatt. Ohne Anmeldung.', en: 'Open workshop. No sign-up needed.' },
  photosIntro: { de: 'Das geht hier:', en: 'Do this here:' },
  timelapseTitle: { de: 'Hier\ngemacht.', en: 'Made\nhere.' },
  calendarTitle: { de: 'Wann ist offen?', en: 'Drop in.' },
};

/** The brand in the form a widget takes: a name that fits and lowercase colours. */
export function brandOf(brand: PosterBrand): PosterBrand {
  const lower = (color: string) => color.toLowerCase();
  return {
    name: [...(brand.name.trim() || NEUTRAL_BRAND.name)].slice(0, POSTER_LIMITS.name).join(''),
    colors: {
      primary: lower(brand.colors.primary),
      secondary: lower(brand.colors.secondary),
      accent: lower(brand.colors.accent),
    },
  };
}

export function defaultPoster(brand: PosterBrand = NEUTRAL_BRAND): SignagePosterWidget {
  return {
    type: 'poster',
    ...brandOf(brand),
    logoMediaId: null,
    languages: 'both',
    languageSeconds: 30,
    appearance: 'schedule',
    darkFrom: '17:00',
    darkUntil: '08:00',
    scenes: [
      { kind: 'machines', seconds: 14 },
      { kind: 'live', seconds: 12 },
      { kind: 'photos', seconds: 20 },
      { kind: 'calendar', seconds: 12 },
      { kind: 'timelapse', seconds: 15 },
    ],
    texts: structuredClone(DEFAULT_TEXTS),
    photos: [],
    drawings: [...POSTER_DRAWINGS],
    machineIds: [],
    timelapseCount: 5,
    timelapseMaxAgeDays: 30,
    qrUrl: '',
  };
}

const COLOR = /^#[0-9a-f]{6}$/;
const CLOCK = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

const within = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
const fits = (text: SignagePosterText, lines: number) =>
  [text.de, text.en].every((value) => [...value].length <= POSTER_LIMITS.text && value.split('\n').length <= lines);

function sceneError({ scenes }: SignagePosterWidget): string | null {
  if (scenes.length === 0) return 'Add at least one scene.';
  if (scenes.length > POSTER_LIMITS.scenes) return `A poster has at most ${POSTER_LIMITS.scenes} scenes.`;
  return scenes.every((scene) => within(scene.seconds, POSTER_LIMITS.minSeconds, POSTER_LIMITS.maxSeconds))
    ? null
    : `A scene stays ${POSTER_LIMITS.minSeconds} to ${POSTER_LIMITS.maxSeconds} seconds.`;
}

function textError({ texts, photos }: SignagePosterWidget): string | null {
  for (const { key, label, lines } of POSTER_TEXT_FIELDS)
    if (!fits(texts[key], lines))
      return `${label}: up to ${POSTER_LIMITS.text} characters${lines > 1 ? ` in ${lines} lines` : ' in one line'}.`;
  if (photos.length > POSTER_LIMITS.photos) return `A poster holds at most ${POSTER_LIMITS.photos} photos.`;
  return photos.every((photo) => fits(photo.caption, 1))
    ? null
    : `A photo's word has up to ${POSTER_LIMITS.text} characters in one line.`;
}

/** An empty address is fine: the poster then has no QR code. */
function addressError(address: string): string | null {
  if (address === '') return null;
  const problem = 'The QR code needs an https:// address without credentials.';
  if (address.length > POSTER_LIMITS.url || !URL.canParse(address)) return problem;
  const url = new URL(address);
  return url.protocol === 'https:' && url.username === '' && url.password === '' ? null : problem;
}

export const posterColorsError = (colors: SignagePosterWidget['colors']) =>
  Object.values(colors).some((color) => !COLOR.test(color)) ? 'Colours must be #rrggbb.' : null;

export function appearanceError(
  widget: Pick<SignagePosterWidget, 'appearance' | 'darkFrom' | 'darkUntil'>,
): string | null {
  if (!CLOCK.test(widget.darkFrom) || !CLOCK.test(widget.darkUntil)) return 'Enter the dark hours as times.';
  return widget.appearance === 'schedule' && widget.darkFrom === widget.darkUntil
    ? 'The dark hours must start and end at different times.'
    : null;
}

export function posterError(widget: SignagePosterWidget): string | null {
  if (widget.name.trim() === '' || [...widget.name].length > POSTER_LIMITS.name)
    return `The name in the column has 1 to ${POSTER_LIMITS.name} characters.`;
  const colors = posterColorsError(widget.colors);
  if (colors) return colors;
  if (!within(widget.languageSeconds, POSTER_LIMITS.minLanguageSeconds, POSTER_LIMITS.maxLanguageSeconds))
    return `A language stays ${POSTER_LIMITS.minLanguageSeconds} to ${POSTER_LIMITS.maxLanguageSeconds} seconds.`;
  const appearance = appearanceError(widget);
  if (appearance) return appearance;
  if (widget.machineIds.length > POSTER_LIMITS.machines)
    return `A poster lists at most ${POSTER_LIMITS.machines} machines.`;
  if (
    !within(widget.timelapseCount, 1, POSTER_LIMITS.timelapseCount) ||
    !within(widget.timelapseMaxAgeDays, 0, POSTER_LIMITS.timelapseMaxAgeDays)
  )
    return 'A timelapse setting is out of range.';
  return sceneError(widget) ?? textError(widget) ?? addressError(widget.qrUrl);
}
