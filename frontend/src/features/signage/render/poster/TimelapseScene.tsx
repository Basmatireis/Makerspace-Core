import { useEffect, useRef, useState } from 'react';
import type { SignagePosterText } from '../../../../api/generated/models';
import { wallTime } from '../dates';
import type { Clip } from '../timelapseModel';
import { fitSize } from './fit';
import { counterText, durationText, linesIn, longDate, WORDS, type Language } from './posterText';
import { SegmentBar } from './SegmentBar';

/** The finished piece stays on for this long (a fifth of short scenes). */
const HOLD_SECONDS = 3;
const FRAME_MS = 1000 / 15;

/**
 * A finished print as a timelapse. The clip is sped up or slowed down so that it ends shortly before the scene does,
 * while the real print time counts up.
 */
export function TimelapseScene({
  clip,
  title,
  languages,
  language,
  timeZone,
  seconds,
  still,
  onError,
}: {
  clip: Clip;
  title: SignagePosterText;
  languages: readonly Language[];
  language: Language;
  timeZone: string | undefined;
  seconds: number;
  still: boolean;
  onError: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [played, setPlayed] = useState(0);
  const share = still ? 1 : played;
  useEffect(() => {
    if (still) return;
    const timer = window.setInterval(() => {
      const element = video.current;
      if (element && element.duration > 0) setPlayed(element.ended ? 1 : element.currentTime / element.duration);
    }, FRAME_MS);
    return () => window.clearInterval(timer);
  }, [still]);
  const fitScene = () => {
    const element = video.current;
    if (!element || !Number.isFinite(element.duration)) return;
    const playing = seconds - Math.min(HOLD_SECONDS, seconds / 5);
    element.playbackRate = Math.min(8, Math.max(0.5, element.duration / playing));
  };
  const minutes = clip.printSeconds ? clip.printSeconds / 60 : null;
  const words = WORDS[language];
  const titleLines = languages.map((item) => linesIn(title, item));
  const titleSize = fitSize(titleLines.flat(), 832, titleLines.some((lines) => lines.length > 2) ? 150 : 220);
  return (
    <div className="po-timelapse">
      <p className="po-k po-title po-timelapse__title" style={{ fontSize: `${titleSize}px` }}>
        {linesIn(title, language).map((line, index) => (
          <span key={index}>{line}</span>
        ))}
      </p>
      <div className="po-live__picture">
        <video
          ref={video}
          src={clip.src}
          muted
          playsInline
          autoPlay={!still}
          preload={still ? 'metadata' : 'auto'}
          onLoadedMetadata={fitScene}
          onError={onError}
        />
      </div>
      <div className="po-info">
        <div className="po-info__head">
          <p className="po-k" style={{ fontSize: `${fitSize([clip.machineName], 520, 150)}px` }}>
            {clip.machineName}
          </p>
          {minutes !== null && <p className="po-k po-info__figure">{counterText(share * minutes)}</p>}
        </div>
        <SegmentBar share={share} />
        <div className="po-m po-info__foot">
          <span>{longDate(wallTime(clip.endedAt, timeZone), language)}</span>
          <span>{minutes !== null && words.printTime(durationText(minutes))}</span>
        </div>
      </div>
    </div>
  );
}
