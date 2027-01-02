import { useState, type CSSProperties, type ReactNode } from 'react';
import { Checkbox } from '@carbon/react';
import { announcementTextColor, TONE_COLORS } from '../signage/announcementLook';
import { useMediaUrl } from '../media/library';
import { placeLabel, type Look, type Place } from './model';

/**
 * One line of places to tick, and below it only the place that was picked last: its preview and its options. A place
 * that is not chosen stays there, greyed and struck through, so nothing moves.
 */
export function Places({
  id,
  places,
  chosen,
  locked = [],
  title,
  text,
  look,
  options,
  front,
  onToggle,
}: {
  id: string;
  places: readonly Place[];
  chosen: readonly Place[];
  /** Places the user may not switch. */
  locked?: readonly Place[];
  title: string;
  text: string;
  look: Look;
  options?: (place: Place) => ReactNode;
  /** A new value brings this place to the front, for example because a choice is missing there. */
  front?: { place: Place };
  onToggle?: (place: Place, on: boolean) => void;
}) {
  const [picked, setPicked] = useState<Place>(places.find((place) => chosen.includes(place)) ?? places[0]);
  const [seen, setSeen] = useState(front);
  if (front !== seen) {
    setSeen(front);
    if (front) setPicked(front.place);
  }
  const shown = places.includes(picked) ? picked : places[0];
  const on = chosen.includes(shown);
  const chosenOptions = on ? options?.(shown) : null;
  return (
    <div className="an-where">
      <div className="an-tabs" role="group" aria-label="Where" style={{ '--an-count': places.length } as CSSProperties}>
        {places.map((place) => {
          const name = placeLabel(place);
          const active = chosen.includes(place);
          return (
            <div key={place} className={shown === place ? 'an-tab an-tab--shown' : 'an-tab'}>
              <Checkbox
                id={`${id}-on-${place}`}
                labelText={`Show on ${name}`}
                hideLabel
                checked={active}
                disabled={!onToggle || locked.includes(place)}
                onChange={(_, { checked }) => {
                  setPicked(place);
                  onToggle?.(place, checked);
                }}
              />
              <button type="button" aria-pressed={shown === place} onClick={() => setPicked(place)}>
                {active ? name : <s>{name}</s>}
              </button>
            </div>
          );
        })}
      </div>
      <div
        className={on ? 'an-preview' : 'an-preview an-preview--off'}
        role="group"
        aria-label={`Preview: ${placeLabel(shown)}`}
      >
        <Preview place={shown} title={title} text={text} look={look} />
      </div>
      {chosenOptions && <div className="an-options">{chosenOptions}</div>}
    </div>
  );
}

/** The announcement in the look of one place. A sketch: the website, the player and the tablet draw the real one. */
function Preview({ place, title, text, look }: { place: Place; title: string; text: string; look: Look }) {
  const imageUrl = useMediaUrl();
  const own = place === 'website' || place === 'screens';
  const color = (own && look.color) || TONE_COLORS[look.tone];
  const style: CSSProperties = {
    backgroundColor: color,
    color: announcementTextColor(color) ?? '#ffffff',
    ...(own && look.imageId
      ? { backgroundImage: `linear-gradient(${color}99, ${color}99), url("${imageUrl(look.imageId)}")` }
      : {}),
  };
  const message = (
    <>
      <strong>{title}</strong>
      {text && <span>{text}</span>}
    </>
  );
  const band = (
    <div className="an-band" style={style}>
      {message}
    </div>
  );
  if (place === 'website')
    return (
      <div className="an-site">
        {band}
        <b aria-hidden="true">Einfach mal machen</b>
      </div>
    );
  if (place === 'screens')
    return (
      <div className={`an-screen an-screen--${look.screensStyle}`}>
        {band}
        {look.screensStyle !== 'full' && <b aria-hidden="true">16:30</b>}
      </div>
    );
  if (place === 'kiosk')
    return look.kioskStyle === 'start' ? (
      <div className="an-kiosk">
        {band}
        <span className="an-tile">Check in</span>
        <span className="an-tile">Check out</span>
      </div>
    ) : (
      <div className="an-kiosk">
        <em>Hello, Alex</em>
        {band}
        {look.mustTap && <span className="an-tile">OK</span>}
      </div>
    );
  return (
    <div className={`an-app an-app--${look.appStyle}`}>
      <div style={look.appStyle === 'banner' ? style : { borderColor: color }}>
        {message}
        {(look.appStyle === 'banner' || look.appStyle === 'dialog') && (
          <small>
            {look.allowLater ? 'Remind me later · ' : ''}
            {look.appStyle === 'dialog' ? 'OK' : 'Close'}
          </small>
        )}
      </div>
    </div>
  );
}
