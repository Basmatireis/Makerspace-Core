import { useEffect, useEffectEvent, useState, type CSSProperties } from 'react';
import type { SignagePosterText } from '../../../../api/generated/models';
import { fitSize } from './fit';
import type { PosterPhoto } from './posterModel';
import { textIn, type Language } from './posterText';

const PHOTO_SECONDS = 5;

/** Photos of projects, each with a word. A visit shows one photo every five seconds, the next visit the following ones. */
export function PhotosScene({
  photos,
  intro,
  languages,
  language,
  turn,
  seconds,
  still,
  onPhoto,
}: {
  photos: readonly PosterPhoto[];
  intro: SignagePosterText;
  languages: readonly Language[];
  language: Language;
  turn: number;
  seconds: number;
  still: boolean;
  /** Called when the next photo comes on. */
  onPhoto: () => void;
}) {
  const [step, setStep] = useState(0);
  const perVisit = Math.min(photos.length, Math.max(1, Math.floor(seconds / PHOTO_SECONDS)));
  const photoSeconds = seconds / perVisit;
  const next = useEffectEvent(() => {
    // The last photo stays until the scene changes.
    if (step + 1 >= perVisit) return;
    setStep(step + 1);
    onPhoto();
  });
  useEffect(() => {
    if (still) return;
    const timer = window.setInterval(() => next(), photoSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [photoSeconds, still]);

  const current = (turn * perVisit + step) % photos.length;
  const caption = textIn(photos[current].caption, language);
  const size = fitSize(
    photos.flatMap((photo) => languages.map((item) => textIn(photo.caption, item))),
    828,
    320,
  );
  const introText = textIn(intro, language);
  return (
    <div className="po-photos" style={{ '--po-photo-seconds': `${photoSeconds}s` } as CSSProperties}>
      {/* The following photo is loaded already, so it does not appear in parts. */}
      {photos.map((photo, index) =>
        index === current || index === (current + 1) % photos.length ? (
          <img
            key={`${index}:${photo.src}`}
            className={index === current ? 'po-photos__photo po-photos__photo--on' : 'po-photos__photo'}
            src={photo.src}
            alt=""
          />
        ) : null,
      )}
      <div className="po-photos__text">
        {introText && <p className="po-m po-photos__intro">{introText}</p>}
        {caption && (
          <p className="po-k po-photos__word" style={{ fontSize: `${size}px` }}>
            {caption}
          </p>
        )}
      </div>
    </div>
  );
}
