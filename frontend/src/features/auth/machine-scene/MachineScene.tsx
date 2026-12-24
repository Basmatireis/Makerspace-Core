import { useEffect, useRef, useState } from 'react';
import { useColorScheme } from '../../../app/colorScheme';
import { useBranding } from '../../branding/branding';
import { type MachineSceneHandle, startMachineScene } from './scene';

export type MachineSceneProps = { playing: boolean; onUnavailable: () => void };

/** Decoration of the sign-in page: the makerspace's machines at work. It shows no real machine status. */
export function MachineScene({ playing, onUnavailable }: MachineSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState<MachineSceneHandle | null>(null);
  // Counts up when the browser gives the graphics context back after taking it away.
  const [contextCount, setContextCount] = useState(0);
  const scheme = useColorScheme();
  const { primary, secondary, accent } = useBranding().colors;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const next = startMachineScene(canvas, scheme, { primary, secondary, accent });
    if (!next) {
      onUnavailable();
      return;
    }
    setScene(next);
    const onLost = (event: Event) => {
      // Without this the browser never restores the context.
      event.preventDefault();
      next.dispose();
    };
    const onRestored = () => setContextCount((count) => count + 1);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      next.dispose();
    };
  }, [scheme, primary, secondary, accent, contextCount, onUnavailable]);

  useEffect(() => scene?.setPlaying(playing), [scene, playing]);

  return <canvas ref={canvasRef} className="login-page__canvas" aria-hidden="true" />;
}
