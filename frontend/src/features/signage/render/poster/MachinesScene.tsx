import { useEffect, useRef } from 'react';
import type { SignagePosterDrawing, SignagePosterWidget } from '../../../../api/generated/models';
import { Blend } from './Blend';
import { DRAWING_SECONDS, drawMachine, STILL_TIME } from './drawing';
import { fitSize } from './fit';
import { drawingPalette, posterPalette } from './posterColors';
import { languagesOf, linesIn, textIn, type Language } from './posterText';

const WIDTH = 904;
const HEIGHT = 590;
/** The animation starts with the machine already at work. */
const LEAD_SECONDS = 1.5;
const FRAME_MS = 1000 / 30;

/** One run of a drawn machine, stretched or squeezed (within limits) to the length of the scene. */
function MachineDrawing({
  kind,
  colors,
  dark,
  seconds,
  animated,
}: {
  kind: SignagePosterDrawing;
  colors: SignagePosterWidget['colors'];
  dark: boolean;
  seconds: number;
  animated: boolean;
}) {
  const { primary, secondary, accent } = colors;
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const palette = posterPalette({ primary, secondary, accent }, dark);
    const view = {
      width: WIDTH,
      height: HEIGHT,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      palette: drawingPalette(palette),
      outline: dark ? palette.highlight : null,
    };
    if (!animated) {
      drawMachine(element, kind, STILL_TIME, { ...view, sway: 0 });
      return;
    }
    const speed = Math.min(1.6, Math.max(0.6, (DRAWING_SECONDS - LEAD_SECONDS) / seconds));
    const started = performance.now();
    let last = -Infinity;
    let frame = 0;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - last < FRAME_MS - 3) return;
      last = now;
      const elapsed = Math.max(0, now - started) / 1000;
      const time = Math.min(DRAWING_SECONDS, elapsed * speed + LEAD_SECONDS);
      drawMachine(element, kind, time, { ...view, sway: 0.1 * Math.sin(elapsed / 2.6) });
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [kind, primary, secondary, accent, dark, seconds, animated]);
  return <canvas ref={canvas} className="po-machines__drawing" aria-hidden="true" />;
}

export function MachinesScene({
  widget,
  language,
  open,
  turn,
  dark,
  seconds,
  animated,
}: {
  widget: SignagePosterWidget;
  language: Language;
  open: boolean;
  turn: number;
  dark: boolean;
  seconds: number;
  animated: boolean;
}) {
  const { closedHeadline, openHeadline, subline } = widget.texts;
  const headline = linesIn(open ? openHeadline : closedHeadline, language);
  const size = fitSize(
    languagesOf(widget).flatMap((item) => [...linesIn(closedHeadline, item), ...linesIn(openHeadline, item)]),
    832,
    270,
  );
  const drawing = widget.drawings[turn % Math.max(1, widget.drawings.length)] as SignagePosterDrawing | undefined;
  return (
    <div className="po-machines">
      <Blend id={`${open}:${language}`}>
        <p className="po-k po-title" style={{ fontSize: `${size}px` }}>
          {headline.map((line, index) => (
            <span key={index}>{line}</span>
          ))}
        </p>
      </Blend>
      {drawing && (
        <MachineDrawing kind={drawing} colors={widget.colors} dark={dark} seconds={seconds} animated={animated} />
      )}
      <p className="po-m po-machines__line">{textIn(subline, language)}</p>
    </div>
  );
}
