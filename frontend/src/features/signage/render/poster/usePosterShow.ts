import { useEffect, useEffectEvent, useState } from 'react';
import type { SignagePosterScene, SignagePosterSceneKind, SignagePosterWidget } from '../../../../api/generated/models';
import { firstPosition, nextPosition, type Position } from './posterModel';

/** Coloured stripes sweep over the stage; the content changes while they cover it. Matches the timing in poster.css. */
const WIPE_COVERED_MS = 660;
const WIPE_MS = 1500;

export type Wipe = { id: number; kind: SignagePosterSceneKind | null };

/** Plays the scenes that have content one after the other. `still` freezes the first one. */
export function usePosterShow(
  widget: Pick<SignagePosterWidget, 'scenes' | 'languageSeconds'>,
  available: Record<SignagePosterSceneKind, boolean>,
  { still, reducedMotion, onChange }: { still: boolean; reducedMotion: boolean; onChange: () => void },
) {
  const { scenes } = widget;
  const [position, setPosition] = useState<Position>(() => firstPosition(widget, available));
  const [wipe, setWipe] = useState<Wipe | null>(null);
  // The scenes can change while the poster is edited, and a scene can run out of content while it is on.
  const scene = scenes[position.index] as SignagePosterScene | undefined;
  const empty = !scenes.some((item) => available[item.kind]);
  const showing = scene ? available[scene.kind] : empty;
  const seconds = scene?.seconds ?? null;

  const land = () => {
    setPosition(nextPosition(widget, available, position));
    onChange();
  };
  const advance = () => {
    if (wipe && wipe.id > position.visit) return;
    if (reducedMotion) {
      land();
      return;
    }
    const next = nextPosition(widget, available, position);
    setWipe({ id: next.visit, kind: scenes[next.index]?.kind ?? null });
  };
  const timeUp = useEffectEvent(advance);
  const covered = useEffectEvent(land);

  useEffect(() => {
    if (still || (showing && seconds === null)) return;
    const timer = window.setTimeout(() => timeUp(), showing && seconds !== null ? seconds * 1000 : 0);
    return () => window.clearTimeout(timer);
  }, [position.visit, showing, seconds, still]);

  useEffect(() => {
    if (!wipe) return;
    const change = window.setTimeout(() => covered(), WIPE_COVERED_MS);
    const done = window.setTimeout(() => setWipe(null), WIPE_MS);
    return () => {
      window.clearTimeout(change);
      window.clearTimeout(done);
    };
  }, [wipe]);

  return { position, scene: showing ? scene : undefined, wipe, skip: advance };
}
