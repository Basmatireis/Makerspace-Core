import type {
  Announcement,
  AnnouncementInput,
  AnnouncementOnAppStyle,
  AnnouncementOnKioskStyle,
  AnnouncementOnScreensStyle,
  AnnouncementSource,
  AutomaticAnnouncement,
  SignageTone,
  WebsiteText,
} from '../../api/generated/models';
import {
  dateInAppTimeZone,
  formatDate,
  formatTime,
  instantToZonedDateTimeValue,
  zonedDateTimeValueToISO,
} from '../../app/dateTime';
import { announcementTextColor } from '../signage/announcementLook';

export type Lang = 'de' | 'en';
export type Place = 'website' | 'screens' | 'kiosk' | 'app';
export type TextDraft = Record<Lang, string>;

export const PLACES: readonly { id: Place; label: string }[] = [
  { id: 'website', label: 'Website' },
  { id: 'screens', label: 'Screens' },
  { id: 'kiosk', label: 'Kiosk' },
  { id: 'app', label: 'App' },
];
export const placeLabel = (place: Place) => PLACES.find(({ id }) => id === place)?.label ?? place;
/** Breaks and events announce themselves here, never in the app. */
export const AUTOMATIC_PLACES = ['website', 'screens', 'kiosk'] as const;
export const SOURCES: readonly { id: AnnouncementSource; label: string }[] = [
  { id: 'breaks', label: 'breaks' },
  { id: 'events', label: 'events' },
];

export const TONES: readonly { id: SignageTone; label: string }[] = [
  { id: 'info', label: 'Info' },
  { id: 'warning', label: 'Warning' },
  { id: 'critical', label: 'Critical' },
  { id: 'neutral', label: 'Neutral' },
];
export const SCREENS_AS: readonly (readonly [AnnouncementOnScreensStyle, string])[] = [
  ['banner', 'Banner on top'],
  ['card', 'Card'],
  ['full', 'Full screen'],
];
export const KIOSK_AS: readonly (readonly [AnnouncementOnKioskStyle, string])[] = [
  ['start', 'On the start screen'],
  ['checkin', 'After every check-in'],
];
export const APP_AS: readonly (readonly [AnnouncementOnAppStyle, string])[] = [
  ['bell', 'Bell only'],
  ['toast', 'Pop-up'],
  ['banner', 'Banner'],
  ['dialog', 'Dialog'],
];

/** The colours and pictures of an announcement; the website and the screens show its own, the others the tone. */
export type Look = Pick<
  Draft,
  'tone' | 'color' | 'imageId' | 'screensStyle' | 'kioskStyle' | 'mustTap' | 'appStyle' | 'allowLater'
>;

/** The form. Options of a place stay while it is unticked, so ticking it again brings them back. */
export type Draft = {
  title: TextDraft;
  text: TextDraft;
  linkUrl: string;
  linkLabel: TextDraft;
  tone: SignageTone;
  color: string | null;
  imageId: string | null;
  /** Local values of the makerspace; an empty start is now, an empty end runs until it is stopped. */
  from: string;
  until: string;
  places: Place[];
  screensStyle: AnnouncementOnScreensStyle;
  /** Empty: every screen. */
  displayIds: string[];
  /** The chosen screens were deleted: it shows on none, and must not turn into one for every screen unasked. */
  displaysGone: boolean;
  kioskStyle: AnnouncementOnKioskStyle;
  mustTap: boolean;
  appStyle: AnnouncementOnAppStyle;
  allowLater: boolean;
  roleIds: string[];
};

const textDraft = (text?: WebsiteText | null): TextDraft => ({ de: text?.de ?? '', en: text?.en ?? '' });
const placesOf = (item: Announcement): Place[] =>
  PLACES.map(({ id }) => id).filter((id) => (id === 'website' ? item.website : item[id] !== null));

export const draftOf = (item: Announcement): Draft => ({
  title: textDraft(item.title),
  text: textDraft(item.text),
  linkUrl: item.linkUrl ?? '',
  linkLabel: textDraft(item.linkLabel),
  tone: item.tone,
  color: item.color,
  imageId: item.imageId,
  from: instantToZonedDateTimeValue(item.startsAt),
  until: item.endsAt ? instantToZonedDateTimeValue(item.endsAt) : '',
  places: placesOf(item),
  screensStyle: item.screens?.style ?? 'banner',
  displayIds: item.screens?.displayIds ?? [],
  displaysGone: item.screens?.displayIds?.length === 0,
  kioskStyle: item.kiosk?.style ?? 'start',
  mustTap: item.kiosk?.mustTap ?? false,
  appStyle: item.app?.style ?? 'bell',
  allowLater: item.app?.allowLater ?? false,
  roleIds: item.app?.roleIds ?? [],
});

/** A new announcement stands everywhere the caller may put it; the app only when it is all they have, as it needs roles. */
export function newDraft(allowed: readonly Place[]): Draft {
  const open = allowed.filter((place) => place !== 'app');
  return {
    title: textDraft(),
    text: textDraft(),
    linkUrl: '',
    linkLabel: textDraft(),
    tone: 'info',
    color: null,
    imageId: null,
    from: '',
    until: '',
    places: open.length > 0 ? open : [...allowed],
    screensStyle: 'banner',
    displayIds: [],
    displaysGone: false,
    kioskStyle: 'start',
    mustTap: false,
    appStyle: 'bell',
    allowLater: false,
    roleIds: [],
  };
}

const textRequest = (text: TextDraft): WebsiteText => ({ de: text.de.trim(), en: text.en.trim() || null });
const optionalText = (text: TextDraft) => (text.de.trim() ? textRequest(text) : null);

/** The request of a form. An untouched start or end keeps its exact moment, which the form shows without seconds. */
export function requestOf(draft: Draft, entry?: Announcement): AnnouncementInput {
  const moment = (value: string, before?: string | null) => {
    if (!value) return null;
    return before && instantToZonedDateTimeValue(before) === value ? before : zonedDateTimeValueToISO(value);
  };
  const has = (place: Place) => draft.places.includes(place);
  const linkUrl = draft.linkUrl.trim() || null;
  return {
    title: textRequest(draft.title),
    text: optionalText(draft.text),
    linkUrl,
    linkLabel: linkUrl ? optionalText(draft.linkLabel) : null,
    tone: draft.tone,
    color: draft.color,
    imageId: draft.imageId,
    startsAt: moment(draft.from, entry?.startsAt),
    endsAt: moment(draft.until, entry?.endsAt),
    website: has('website'),
    screens: has('screens')
      ? { style: draft.screensStyle, displayIds: draft.displayIds.length > 0 ? draft.displayIds : null }
      : null,
    kiosk: has('kiosk') ? { style: draft.kioskStyle, mustTap: draft.kioskStyle === 'checkin' && draft.mustTap } : null,
    app: has('app')
      ? { style: draft.appStyle, allowLater: canPostpone(draft.appStyle) && draft.allowLater, roleIds: draft.roleIds }
      : null,
  };
}

/** Only a banner and a dialog stay until somebody closes them. */
export const canPostpone = (style: AnnouncementOnAppStyle) => style === 'banner' || style === 'dialog';

export type Problems = Partial<
  Record<'title' | 'text' | 'places' | 'screens' | 'roles' | 'from' | 'until' | 'link' | 'linkLabel' | 'color', string>
>;

const exists = (value: string) => {
  try {
    return Boolean(zonedDateTimeValueToISO(value));
  } catch {
    return false;
  }
};
/** Only the website has a button for the link, and only a link needs one. */
export const hasButton = (draft: Draft) => draft.places.includes('website') && draft.linkUrl.trim() !== '';

export function problemsOf(draft: Draft): Problems {
  const problems: Problems = {};
  if (!draft.title.de.trim()) problems.title = 'Enter a German title';
  if (draft.text.en.trim() && !draft.text.de.trim()) problems.text = 'Enter the German text too';
  if (draft.places.length === 0) problems.places = 'Choose at least one place';
  if (draft.places.includes('app') && draft.roleIds.length === 0) problems.roles = 'Choose at least one role';
  if (draft.places.includes('screens') && draft.displaysGone)
    problems.screens = 'The chosen screens were deleted. Choose others.';
  // In the night the clocks change, an hour does not exist.
  if (draft.from && !exists(draft.from)) problems.from = 'This time does not exist';
  if (draft.until && !exists(draft.until)) problems.until = 'This time does not exist';
  // Both are local values of one zone in ISO order, so they compare as text.
  if (draft.until && draft.from && draft.until <= draft.from) problems.until = 'The end must be after the start';
  if (draft.linkUrl.trim().startsWith('/') && draft.places.includes('website') && draft.places.includes('app'))
    problems.link = 'For the website and the app, enter the full https:// address';
  if (hasButton(draft) && draft.linkLabel.en.trim() && !draft.linkLabel.de.trim())
    problems.linkLabel = 'Enter the German button text too';
  if (draft.color && !announcementTextColor(draft.color))
    problems.color = 'Text is hard to read on this colour. Choose a lighter or darker one.';
  return problems;
}

export type Status = 'live' | 'planned' | 'ended' | 'off';
export const STATUS: Record<Status, { label: string; type: 'green' | 'blue' | 'gray' }> = {
  live: { label: 'Showing', type: 'green' },
  planned: { label: 'Planned', type: 'blue' },
  ended: { label: 'Ended', type: 'gray' },
  off: { label: 'Off', type: 'gray' },
};
const ORDER: Record<Status, number> = { live: 0, planned: 1, off: 2, ended: 3 };

/** What stands in one row of the list, whether somebody wrote it or a break or an event announces itself. */
export type Row = {
  id: string;
  title: string;
  text: string;
  /** The German title and text, so that the search finds them too. */
  german?: string;
  where: string;
  startsAt: string;
  endsAt: string | null;
  status: Status;
  entry?: Announcement;
  automatic?: AutomaticAnnouncement;
  /** Started on Signage before this page existed; it can only be stopped. */
  signage?: { id: string; version: number };
};

export function statusOf(
  item: { startsAt: string; endsAt: string | null },
  shownSomewhere: boolean,
  now: number,
): Status {
  if (item.endsAt && Date.parse(item.endsAt) <= now) return 'ended';
  if (!shownSomewhere) return 'off';
  return Date.parse(item.startsAt) > now ? 'planned' : 'live';
}

/** What shows now first, then what comes next; ended ones last, the latest first. */
export function compareRows(a: Row, b: Row): number {
  if (a.status !== b.status) return ORDER[a.status] - ORDER[b.status];
  return a.status === 'ended'
    ? (b.endsAt ?? '').localeCompare(a.endsAt ?? '')
    : a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id);
}

const names = (choices: readonly { id: string; name: string }[], ids: readonly string[]) =>
  choices.filter(({ id }) => ids.includes(id)).map(({ name }) => name);
const withNames = (label: string, chosen: string[]) => (chosen.length > 0 ? `${label}: ${chosen.join(', ')}` : label);

export function whereOf(
  item: Announcement,
  displays: readonly { id: string; name: string }[],
  roles: readonly { id: string; name: string }[],
): string {
  return placesOf(item)
    .map((place) => {
      if (place === 'screens') return withNames('Screens', names(displays, item.screens?.displayIds ?? []));
      if (place === 'app') return withNames('App', names(roles, item.app?.roleIds ?? []));
      return placeLabel(place);
    })
    .join(' · ');
}

export function when({ startsAt, endsAt }: { startsAt: string; endsAt: string | null }, now: number): string {
  if (!endsAt)
    return `${Date.parse(startsAt) > now ? 'From' : 'Since'} ${formatDate(startsAt)}, ${formatTime(startsAt)}, until stopped`;
  return dateInAppTimeZone(startsAt) === dateInAppTimeZone(endsAt)
    ? `${formatDate(startsAt)}, ${formatTime(startsAt)} – ${formatTime(endsAt)}`
    : `${formatDate(startsAt)}, ${formatTime(startsAt)} – ${formatDate(endsAt)}, ${formatTime(endsAt)}`;
}

/** The German text stands in where there is no English one, as on every place. */
export const say = (text: TextDraft, lang: Lang) => (lang === 'en' && text.en.trim() ? text.en : text.de);

/** How the app itself, which is in English, names an announcement. */
export const inApp = (text?: WebsiteText | null) => say(textDraft(text), 'en');
