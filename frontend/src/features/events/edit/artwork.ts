import { queryOptions } from '@tanstack/react-query';
import { downloadEventFile } from '../../../api/generated/events/events';
import type { Event, EventBannerPlace, EventDrawing, EventFile } from '../../../api/generated/models';
import { accentOf } from '../home/model';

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

/** Text colours of the website. */
export const DARK_TEXT = '#171131';
export const WHITE_TEXT = '#ffffff';

const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const channel = (hex: string, at: number) => linear(parseInt(hex.slice(at, at + 2), 16) / 255);
export const luminanceOf = (hex: string) =>
  0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
/** Dark or white text on an event colour, whichever has more contrast, like on the website. */
export function textOn(hex: string): string {
  const luminance = luminanceOf(hex);
  // The website's dark ink has a luminance of about 0.007.
  return (luminance + 0.05) / 0.057 >= 1.05 / (luminance + 0.05) ? DARK_TEXT : WHITE_TEXT;
}

export const colours = (event: Event) => {
  const color = accentOf(event.id, event.color);
  return { backgroundColor: color, color: textOn(color) };
};

/** Colour of the text on an image that fills the head of the event's page; null when nothing stands behind the text. */
export const filledTextColor = (artwork: Artwork | null, place: EventBannerPlace) =>
  place === 'page' && artwork?.kind === 'image' && artwork.file.isBanner
    ? (artwork.file.bannerTextColor ?? null)
    : null;

/** Colour of the box behind that text; null for text right on the image. */
export const boxColor = (artwork: Artwork | null, place: EventBannerPlace) =>
  filledTextColor(artwork, place) && artwork?.kind === 'image' ? (artwork.file.bannerBackgroundColor ?? null) : null;

/** Internal images have no address of their own that an <img> could show, so the file is fetched. */
export const eventImageQueryOptions = (file: EventFile) =>
  queryOptions({
    queryKey: ['event-image', file.id],
    queryFn: () => downloadEventFile(file.eventId, file.id),
    staleTime: Infinity,
  });

/** Luminance of sample points where the text stands, the left of the image; the event colour shows through. */
export async function measureImage(image: Blob, background: string): Promise<number[]> {
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [48, 32];
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No canvas');
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, bitmap.width * 0.6, bitmap.height, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return Array.from({ length: data.length / 4 }, (_, point) => {
    const [red, green, blue] = [0, 1, 2].map((at) => linear((data[point * 4 + at] ?? 0) / 255)) as [
      number,
      number,
      number,
    ];
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  });
}

/** Share of the points on which text in this colour is hard to read (by default less than 3:1, the limit for large text). */
export function hardToRead(points: number[], color: string, contrast = 3): number {
  const text = luminanceOf(color);
  const poor = points.filter((point) => (Math.max(point, text) + 0.05) / (Math.min(point, text) + 0.05) < contrast);
  return points.length ? poor.length / points.length : 0;
}

/** White or dark, whichever is readable on more of the image. */
export const textOnImage = (points: number[]) =>
  hardToRead(points, DARK_TEXT) < hardToRead(points, WHITE_TEXT) ? DARK_TEXT : WHITE_TEXT;
