import { useState, useSyncExternalStore, type CSSProperties } from 'react';
import type { SignagePosterSceneKind, SignagePosterWidget } from '../../../../api/generated/models';
import { wallTime } from '../dates';
import type { RenderData } from '../types';
import { CalendarScene } from './CalendarScene';
import { fitSize, useDisplayFont } from './fit';
import { LiveScene } from './LiveScene';
import { MachinesScene } from './MachinesScene';
import { NextOpenDay } from './NextOpenDay';
import { PhotosScene } from './PhotosScene';
import { paletteCss, posterPalette } from './posterColors';
import {
  availableKinds,
  isDark,
  languageOf,
  livePrinters,
  openDaysAt,
  posterClips,
  posterPhotos,
  printersOnTurn,
} from './posterModel';
import { languagesOf, tagText } from './posterText';
import { TimelapseScene } from './TimelapseScene';
import { usePosterShow } from './usePosterShow';
import './poster.css';

// The poster: a whole advertising screen in one block. A column with clock, day and name, a stage with changing scenes
// and the next open day with its QR code. It is drawn for 1080 × 1920 and scaled into its block.

const WIDTH = 1080;
const HEIGHT = 1920;
const NAME_LENGTH = 1270;
/** Length of the scene that is shown while no configured scene has content. */
const EMPTY_SECONDS = 14;
const STRIPES = [0, 1, 2, 3, 4, 5];

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const subscribeMotion = (listener: () => void) => {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
};
const useReducedMotion = () => useSyncExternalStore(subscribeMotion, () => window.matchMedia(REDUCED_MOTION).matches);

const pad = (value: number) => String(value).padStart(2, '0');

export function PosterWidget({
  widget,
  data,
  width,
  height,
}: {
  widget: SignagePosterWidget;
  data: RenderData;
  /** Size of the block in grid units. */
  width: number;
  height: number;
}) {
  const fontReady = useDisplayFont();
  const reducedMotion = useReducedMotion();
  const still = Boolean(data.still);
  const [alternate, setAlternate] = useState(false);
  // With every new content the column changes its colour half of the time.
  const maybeChangeColumn = () => {
    if (Math.random() < 0.5) setAlternate((value) => !value);
  };
  const { position, scene, wipe, skip } = usePosterShow(widget, availableKinds(widget, data), {
    still,
    reducedMotion,
    onChange: maybeChangeColumn,
  });

  const now = wallTime(data.now, data.timeZone);
  const dark = isDark(widget, now);
  const palette = posterPalette(widget.colors, dark);
  const languages = languagesOf(widget);
  const language = languageOf(widget, position);
  const logo = widget.logoMediaId ? data.assetUrl(widget.logoMediaId) : null;
  const scale = Math.min(width / WIDTH, height / HEIGHT);

  const stage = (kind: SignagePosterSceneKind, seconds: number) => {
    switch (kind) {
      case 'machines':
        return (
          <MachinesScene
            widget={widget}
            language={language}
            open={openDaysAt(data.openDays, data.now).current !== null}
            turn={position.turn}
            dark={dark}
            seconds={seconds}
            animated={!still && !reducedMotion}
          />
        );
      case 'live':
        return (
          <LiveScene
            printers={printersOnTurn(livePrinters(widget, data), position.turn)}
            data={data}
            language={language}
          />
        );
      case 'photos':
        return (
          <PhotosScene
            photos={posterPhotos(widget, data)}
            intro={widget.texts.photosIntro}
            languages={languages}
            language={language}
            turn={position.turn}
            seconds={seconds}
            still={still}
            onPhoto={maybeChangeColumn}
          />
        );
      case 'calendar':
        return (
          <CalendarScene data={data} title={widget.texts.calendarTitle} languages={languages} language={language} />
        );
      case 'timelapse': {
        const clips = posterClips(widget, data);
        return (
          <TimelapseScene
            clip={clips[position.turn % clips.length]}
            title={widget.texts.timelapseTitle}
            languages={languages}
            language={language}
            timeZone={data.timeZone}
            seconds={seconds}
            still={still}
            onError={skip}
          />
        );
      }
    }
  };

  return (
    <div
      className={dark ? 'po po--dark' : 'po'}
      lang={language}
      style={{ ...paletteCss(palette), '--po-scale': scale } as CSSProperties}
    >
      {fontReady && (
        <div className="po__sheet">
          <div className={alternate ? 'po-column po-column--alternate' : 'po-column'}>
            <p className="po-k po-column__clock">
              <span>{pad(now.hour)}</span>
              <span>{pad(now.minute)}</span>
            </p>
            <p className="po-m po-column__day">{tagText(now, language)}</p>
            <p className="po-k po-column__name" style={{ fontSize: `${fitSize([widget.name], NAME_LENGTH, 212)}px` }}>
              {widget.name}
            </p>
            <div className="po-column__logo">{logo && <img src={logo} alt="" />}</div>
          </div>
          <div className="po-stage">
            {/* Both keys count the visits. They must differ, or the wipe starts again with the new scene. */}
            <div key={`scene ${position.visit}`} className="po-stage__scene">
              {scene ? stage(scene.kind, scene.seconds) : position.index === -1 && stage('machines', EMPTY_SECONDS)}
            </div>
            {wipe && (
              <div key={`wipe ${wipe.id}`} className={`po-wipe po-wipe--${wipe.kind ?? 'machines'}`} aria-hidden="true">
                {STRIPES.map((stripe) => (
                  <i key={stripe} style={{ '--po-stripe': stripe } as CSSProperties} />
                ))}
              </div>
            )}
          </div>
          <NextOpenDay data={data} languages={languages} language={language} qrUrl={widget.qrUrl} />
        </div>
      )}
    </div>
  );
}
