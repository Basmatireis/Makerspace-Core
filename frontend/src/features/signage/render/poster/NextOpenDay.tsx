import { useMemo } from 'react';
import { wallTime } from '../dates';
import { qrModules } from '../qr';
import type { RenderData, RenderOpenDay } from '../types';
import { Blend } from './Blend';
import { fitSize } from './fit';
import { openDaysAt } from './posterModel';
import { headlineDate, hoursText, shortDate, timeText, WORDS, type Language } from './posterText';

const WIDTH = 832;
const WIDTH_BESIDE_CODE = 600;

function QrCode({ url }: { url: string }) {
  const path = useMemo(() => {
    const modules = qrModules(url);
    if (!modules) return null;
    const cells = modules.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : [])));
    return { d: cells.join(''), size: modules.length };
  }, [url]);
  if (!path) return null;
  return (
    <svg
      className="po-next__code"
      viewBox={`-3 -3 ${path.size + 6} ${path.size + 6}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`QR code for ${url}`}
    >
      <path d={path.d} />
    </svg>
  );
}

/** The fixed area at the bottom: the next open day or, while one runs, until when it is open. */
export function NextOpenDay({
  data,
  languages,
  language,
  qrUrl,
}: {
  data: RenderData;
  languages: readonly Language[];
  language: Language;
  qrUrl: string;
}) {
  const { timeZone } = data;
  const { current, upcoming } = openDaysAt(data.openDays, data.now);
  const next = upcoming[0] as RenderOpenDay | undefined;
  const words = WORDS[language];
  const at = (instant: string) => wallTime(instant, timeZone);
  const hours = (day: RenderOpenDay, item: Language) => hoursText(at(day.startsAt), at(day.endsAt), item);
  const bigText = (open: boolean, item: Language) => {
    if (open) return WORDS[item].openNow;
    return next ? headlineDate(at(next.startsAt), item) : WORDS[item].noOpenDay;
  };
  const timeLine = (open: boolean, item: Language) => {
    if (open) return current ? WORDS[item].until(timeText(at(current.endsAt), item)) : '';
    return next ? hours(next, item) : '';
  };
  const open = current !== null;
  const following = upcoming.slice(1, 3).map((day) => shortDate(at(day.startsAt), language));
  const last = open
    ? next && words.next(shortDate(at(next.startsAt), language), hours(next, language))
    : next
      ? following.length > 0 && words.then(following)
      : words.datesFollow;
  const bothStates = (text: typeof bigText) => languages.flatMap((item) => [text(true, item), text(false, item)]);
  const big = bigText(open, language);
  const time = timeLine(open, language);
  return (
    <div className={open ? 'po-next po-next--open' : 'po-next'}>
      <Blend id={[open, big, time, last].join('|')}>
        <div className={open ? 'po-next__text po-next__text--open' : 'po-next__text'}>
          <p className="po-m po-next__label">{open ? words.openDay : words.nextOpenDay}</p>
          <p className="po-k po-next__big" style={{ fontSize: `${fitSize(bothStates(bigText), WIDTH, 240)}px` }}>
            {big}
          </p>
          <p
            className="po-k po-next__time"
            style={{ fontSize: `${fitSize(bothStates(timeLine), qrUrl ? WIDTH_BESIDE_CODE : WIDTH, 178)}px` }}
          >
            {time}
          </p>
          <p className="po-m po-next__last">{last}</p>
        </div>
      </Blend>
      {qrUrl && <QrCode url={qrUrl} />}
    </div>
  );
}
