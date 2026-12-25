import type { WebsitePostPattern } from '../../api/generated/models';
import { drawingUrl } from '../events/drawings';
import { isGeneral } from './patterns';

const samples = import.meta.glob<string>('./patterns/*.webp', { eager: true, query: '?url', import: 'default' });
const previews = import.meta.glob<string>('./previews/*.webp', { eager: true, query: '?url', import: 'default' });

/** What a pattern is about, small and in the colour of the post. */
export function PatternSample({ pattern, hex }: { pattern: WebsitePostPattern; hex: string }) {
  const url = isGeneral(pattern) ? samples[`./patterns/${pattern}.webp`] : drawingUrl(pattern);
  const mask = `url("${url}") center / contain no-repeat`;
  return (
    <span aria-hidden="true" className="ws-sample">
      <span style={{ background: hex, mask, WebkitMask: mask }} />
    </span>
  );
}

/**
 * The pattern as the website draws it. The things that stand out are holes in the image, so the colour behind it shows.
 * Which things stand next to each other differs a little on the website, where it depends on the colour.
 */
export function PatternView({
  pattern,
  hex,
  className = '',
}: {
  pattern: WebsitePostPattern | null;
  hex: string;
  className?: string;
}) {
  const image = `url("${previews[`./previews/${pattern ?? 'machines'}.webp`]}")`;
  return (
    <div
      aria-hidden="true"
      className={`ws-pattern ${className}`}
      data-pattern={pattern ?? 'automatic'}
      style={{ backgroundColor: hex, backgroundImage: image }}
    />
  );
}
