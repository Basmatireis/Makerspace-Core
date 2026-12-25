import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { downloadEventFile } from '../../../api/generated/events/events';
import type { EventFile } from '../../../api/generated/models';
import { drawingUrl } from '../drawings';
import type { Artwork } from './artwork';

/** A drawing in the text colour, an uploaded image, or a note that the website chooses. Decorative: say it in text. */
export function ArtworkView({ artwork }: { artwork: Artwork | null }) {
  if (!artwork)
    return (
      <span className="evw-art evw-art--auto" aria-hidden="true">
        Drawing by title
      </span>
    );
  if (artwork.kind === 'image') return <EventImage file={artwork.file} />;
  const mask = `url("${drawingUrl(artwork.drawing)}")`;
  return (
    <span
      className="evw-art evw-art--drawing"
      aria-hidden="true"
      style={{ maskImage: mask, WebkitMaskImage: mask }}
      data-drawing={artwork.drawing}
    />
  );
}

/** Internal images have no address of their own that an <img> could show, so the file is fetched. */
function EventImage({ file }: { file: EventFile }) {
  const blob = useQuery({
    queryKey: ['event-image', file.id],
    queryFn: () => downloadEventFile(file.eventId, file.id),
    staleTime: Infinity,
  }).data;
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return;
    const next = URL.createObjectURL(new Blob([blob], { type: file.contentType }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob, file.contentType]);
  return url ? <img className="evw-art" src={url} alt="" /> : <span className="evw-art" aria-hidden="true" />;
}
