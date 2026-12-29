import { useEffect, useEffectEvent, useState } from 'react';
import type { SignagePosterScene, SignagePosterSceneKind, SignagePosterWidget } from '../../../../api/generated/models';
import { firstPosition, nextPosition, type Position } from './posterModel';

/**
 * Coloured stripes sweep over the stage; the content changes while they cover it. In poster.css the last stripe arrives
 * after 835 ms and leaves after 1675 ms. A busy device paints the first frame late, so the stripes stay a little longer:
 * they are invisible by then.
 */
const WIPE_COVERED_MS = 860;
const WIPE_MS = 2000;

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
  // The visit whose scene could not play.
  const [failed, setFailed] = useState<number | null>(null);
  const over = !showing || failed === position.visit;
  const wiping = wipe !== null;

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
    if (still || over || seconds === null) return;
    const timer = window.setTimeout(() => timeUp(), seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [position.visit, over, seconds, still]);

  // A scene that ran out of content or cannot play ends early, but the stripes that brought it finish first.
  useEffect(() => {
    if (still || !over || wiping) return;
    const timer = window.setTimeout(() => timeUp(), 0);
    return () => window.clearTimeout(timer);
  }, [position.visit, over, wiping, still]);

  useEffect(() => {
    if (!wipe) return;
    const change = window.setTimeout(() => covered(), WIPE_COVERED_MS);
    const done = window.setTimeout(() => setWipe(null), WIPE_MS);
    return () => {
      window.clearTimeout(change);
      window.clearTimeout(done);
    };
  }, [wipe]);

  return { position, scene: showing ? scene : undefined, wipe, skip: () => setFailed(position.visit) };
}
