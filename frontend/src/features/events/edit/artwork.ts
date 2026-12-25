import type { Event, EventBannerPlace, EventDrawing, EventFile } from '../../../api/generated/models';

/** What the website shows with an event in one place; null leaves it to the default of that place. */
export type Artwork = { kind: 'drawing'; drawing: EventDrawing } | { kind: 'image'; file: EventFile };

/** The choice made for a place, without the fallback to the other one. An image comes before a drawing. */
export function chosenArtwork(event: Event, files: EventFile[], place: EventBannerPlace): Artwork | null {
  const file = files.find((item) => (place === 'page' ? item.isBanner : item.isOverviewBanner));
  if (file) return { kind: 'image', file };
  const drawing = place === 'page' ? event.pageDrawing : event.overviewDrawing;
  return drawing ? { kind: 'drawing', drawing } : null;
}

/** What visitors get to see: the page follows the overview until it has a choice of its own. */
export const shownArtwork = (event: Event, files: EventFile[], place: EventBannerPlace): Artwork | null =>
  chosenArtwork(event, files, place) ?? (place === 'page' ? chosenArtwork(event, files, 'overview') : null);

const channel = (hex: string, at: number) => {
  const value = parseInt(hex.slice(at, at + 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
/** Dark or white text on an event colour, whichever has more contrast, like on the website. */
export function textOn(hex: string): string {
  const luminance = 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
  // The website's dark ink has a luminance of about 0.007.
  return (luminance + 0.05) / 0.057 >= 1.05 / (luminance + 0.05) ? '#171131' : '#ffffff';
}
