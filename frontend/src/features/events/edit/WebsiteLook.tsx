import './websiteLook.scss';
import { Edit } from '@carbon/icons-react';
import { Button, Tile } from '@carbon/react';
import { lazy, Suspense, useState } from 'react';
import type { Event, EventBannerPlace, EventFile, PublicEvent } from '../../../api/generated/models';
import { APP_TIME_ZONE } from '../../../app/dateTime';
import { SectionHeading } from '../components/Layout';
import { DRAWING_LABELS } from '../drawings';
import { ArtworkView } from './ArtworkView';
import { boxColor, chosenArtwork, colours, filledTextColor, shownArtwork } from './artwork';

const ArtworkDialog = lazy(() => import('./ArtworkDialog').then((module) => ({ default: module.ArtworkDialog })));

const day = (value: string) =>
  new Intl.DateTimeFormat('de-AT', { weekday: 'short', day: 'numeric', month: 'long', timeZone: APP_TIME_ZONE })
    .format(new Date(value))
    .replace(',', '');

/** Sketch of the event on the website, in German like its first language: the card in the list or the page's head. */
export function WebsitePreview({
  event,
  shown,
  files,
  place,
}: {
  event: Event;
  /** The public view with the texts as they are typed. */
  shown: PublicEvent;
  files: EventFile[];
  place: EventBannerPlace;
}) {
  const start = (shown.sessions.length ? shown.sessions : shown.shifts).map((item) => item.startsAt).sort()[0];
  const date = start ? day(start) : 'Termin folgt';
  const text = shown.description?.trim().split(/\n\s*\n/)[0];
  const artwork = shownArtwork(event, files, place);
  const textColor = filledTextColor(artwork, place);
  const box = boxColor(artwork, place);
  return (
    <div
      className={`evw-site evw-site--${place}${textColor ? ' evw-site--filled' : ''}`}
      style={{ ...colours(event), ...(textColor && { color: textColor }) }}
      lang="de"
    >
      <div
        className={`evw-site__text${box ? ' evw-site__text--box' : ''}`}
        style={box ? { background: box } : undefined}
      >
        {place === 'overview' && <p className="evw-site__mono">{date}</p>}
        <h3>{shown.title.trim() || 'Noch kein Titel'}</h3>
        {place === 'overview' && text && <p className="evw-site__intro">{text}</p>}
        {place === 'page' && (
          <dl>
            <div>
              <dt className="evw-site__mono">Wann</dt>
              <dd>{date}</dd>
            </div>
            {shown.location?.trim() && (
              <div>
                <dt className="evw-site__mono">Wo</dt>
                <dd>{shown.location.trim()}</dd>
              </div>
            )}
          </dl>
        )}
      </div>
      <ArtworkView artwork={artwork} />
    </div>
  );
}

const PLACES: { place: EventBannerPlace; title: string; fallback: string }[] = [
  { place: 'overview', title: 'In the overview', fallback: 'Automatic, by the title' },
  { place: 'page', title: 'On the event page', fallback: 'Same as in the overview' },
];

/** The two banners of the website side by side, each with what it shows now and a way to change it. */
export function BannerTile({ event, files, canManage }: { event: Event; files: EventFile[]; canManage: boolean }) {
  const [editing, setEditing] = useState<EventBannerPlace | null>(null);
  return (
    <Tile>
      <SectionHeading title="Banners on the website" />
      <div className="evw-places">
        {PLACES.map(({ place, title, fallback }) => {
          const chosen = chosenArtwork(event, files, place);
          return (
            <section key={place} className="evw-place" aria-label={title}>
              <div className="evw-place__art" style={colours(event)}>
                <ArtworkView artwork={shownArtwork(event, files, place)} />
              </div>
              <div className="evw-place__text">
                <strong>{title}</strong>
                <span className="ev-secondary">
                  {!chosen
                    ? fallback
                    : chosen.kind === 'image'
                      ? chosen.file.originalFilename
                      : DRAWING_LABELS[chosen.drawing]}
                </span>
              </div>
              {canManage && (
                <Button
                  kind="tertiary"
                  size="sm"
                  renderIcon={Edit}
                  aria-label={`Change banner ${title.toLowerCase()}`}
                  onClick={() => setEditing(place)}
                >
                  Change
                </Button>
              )}
            </section>
          );
        })}
      </div>
      {editing && (
        <Suspense fallback={null}>
          <ArtworkDialog event={event} files={files} place={editing} onClose={() => setEditing(null)} />
        </Suspense>
      )}
    </Tile>
  );
}
