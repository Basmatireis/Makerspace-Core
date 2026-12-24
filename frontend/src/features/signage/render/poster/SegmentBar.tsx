import type { CSSProperties } from 'react';

const SEGMENTS = 40;

/** The progress as 40 segments; with `growing` the next segment fills up again and again. */
export function SegmentBar({ share, growing = false }: { share: number; growing?: boolean }) {
  const filled = Math.min(SEGMENTS, Math.max(0, Math.round(share * SEGMENTS)));
  return (
    <div className="po-bar" style={{ '--po-filled': filled } as CSSProperties} aria-hidden="true">
      <i />
      {growing && filled < SEGMENTS && <b />}
    </div>
  );
}
