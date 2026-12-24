import { useEffect, useState, type ReactNode } from 'react';

/** Matches the animations of `.po-blend` in poster.css. */
const BLEND_MS = 1500;

/** Fades from the old content to the new one when `id` changes: first the old text goes, then the new one comes. */
export function Blend({ id, children }: { id: string; children: ReactNode }) {
  const [shown, setShown] = useState({ id, children });
  const [leaving, setLeaving] = useState<{ id: string; children: ReactNode } | null>(null);
  if (shown.id !== id) {
    setLeaving(shown);
    setShown({ id, children });
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), BLEND_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  return (
    <>
      {leaving && (
        <div key={`leaving ${leaving.id}`} className="po-blend po-blend--out" aria-hidden="true">
          {leaving.children}
        </div>
      )}
      <div key={id} className={leaving ? 'po-blend po-blend--in' : 'po-blend'}>
        {children}
      </div>
    </>
  );
}
