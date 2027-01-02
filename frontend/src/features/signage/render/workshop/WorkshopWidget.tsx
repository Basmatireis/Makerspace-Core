import { useEffect, useRef, useState, type AnimationEvent, type CSSProperties, type ReactNode } from 'react';
import type {
  SignagePosterDrawing,
  SignageWorkshopMachine,
  SignageWorkshopWidget,
} from '../../../../api/generated/models';
import { wallTime } from '../dates';
import { CalendarScene } from '../poster/CalendarScene';
import { drawMachine, STILL_TIME } from '../poster/drawing';
import { fitSize, useDisplayFont } from '../poster/fit';
import { paletteCss, posterPalette, textOnColor } from '../poster/posterColors';
import { isDark, openDaysAt } from '../poster/posterModel';
import { durationText, headlineDate, hoursText, shortDate, timeText, WORDS } from '../poster/posterText';
import { SegmentBar } from '../poster/SegmentBar';
import { RichText } from '../RichTextView';
import type { RenderAnnouncement, RenderData, RenderMachine, RenderTodo } from '../types';
import h2d from './h2d.webp';
import { dueOf, machineFigures, noticeOf, shownPrinters, todoRows } from './workshopModel';
import x1c from './x1c.webp';
import '../poster/poster.css';
import './workshop.css';

// The workshop screen: one picture over the two monitors of a makerspace PC, for the people working there. The left
// monitor shows clock, printers and the next open day, the right one the to-dos and the calendar. It is drawn for
// 3840 × 1080 and scaled into its block; nothing that has to be read lies across the middle.

const WIDTH = 3840;
const HEIGHT = 1080;
/** Left monitor without the column. */
const STAGE_WIDTH = 1690;
const PICTURE_HEIGHT = 500;
const NAME_LENGTH = 420;
const NOTICE_WIDTH = 590;
const TITLE_WIDTH = 690;
/** A longer to-do gets two lines in the smaller size instead of one tiny line. */
const SMALLEST_TITLE = 58;
const LONG_TITLE = 56;
const PRINTERS = { x1c, h2d };
const TITLE = { de: '', en: 'Calendar' };

const pad = (value: number) => String(value).padStart(2, '0');

/** One of the drawn machines as plain lines. */
function LineDrawing({
  kind,
  color = '#ffffff',
  width,
  height,
}: {
  kind: SignagePosterDrawing;
  color?: string;
  width: number;
  height: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current) return;
    drawMachine(canvas.current, kind, STILL_TIME, {
      width,
      height,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      // The outline style uses only its line colour.
      palette: { ink: color, primary: color, secondary: color, accent: color },
      outline: color,
      sway: 0,
    });
  }, [kind, color, width, height]);
  return <canvas ref={canvas} style={{ inlineSize: width, blockSize: height }} aria-hidden="true" />;
}

function PrinterDrawing({ drawing, width }: { drawing: SignageWorkshopMachine['drawing']; width: number }) {
  return drawing === 'printer' ? (
    <LineDrawing kind="printer" width={width - 60} height={PICTURE_HEIGHT - 60} />
  ) : (
    <img src={PRINTERS[drawing]} alt="" />
  );
}

/** Stands on the picture only while the camera's video beside it really plays, not while it connects. */
function LiveBadge() {
  const badge = useRef<HTMLParagraphElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const picture = badge.current?.parentElement;
    const update = (event: Event) => setPlaying(event.type === 'playing');
    // Media events do not bubble.
    for (const type of ['playing', 'emptied']) picture?.addEventListener(type, update, true);
    return () => {
      for (const type of ['playing', 'emptied']) picture?.removeEventListener(type, update, true);
    };
  }, []);
  return (
    <p ref={badge} className="po-k ws-printer__live" hidden={!playing}>
      {WORDS.en.live}
    </p>
  );
}

function Printer({
  machine,
  drawing,
  data,
  width,
}: {
  machine: RenderMachine;
  drawing: SignageWorkshopMachine['drawing'];
  data: RenderData;
  width: number;
}) {
  const { figure, line, printing } = machineFigures(machine, data.liveAvailable);
  const camera = printing && !data.unavailableCameras?.has(machine.machineId) ? data.cameraView?.(machine) : null;
  const left = machine.remainingMinutes;
  return (
    <div className="ws-printer">
      <div className="ws-printer__picture">
        {/* The drawing also stands in until the camera's first picture arrives. */}
        <PrinterDrawing drawing={drawing} width={width} />
        {camera && (
          <>
            {camera}
            <LiveBadge />
          </>
        )}
      </div>
      <div className="ws-printer__info">
        <div>
          <p className="po-k" style={{ fontSize: `${fitSize([machine.name], width - (figure ? 262 : 56), 112)}px` }}>
            {machine.name}
          </p>
          {figure && <p className="po-k ws-printer__figure">{figure}</p>}
        </div>
        {printing && machine.progressPercent !== null && (
          <SegmentBar share={machine.progressPercent / 100} growing={machine.state === 'printing' && !data.still} />
        )}
        {printing && left !== null && machine.state === 'printing' ? (
          <div>
            <p className="po-m">Done {timeText(wallTime(data.now + left * 60_000, data.timeZone), 'en')}</p>
            <p className="po-m">{WORDS.en.left(durationText(left))}</p>
          </div>
        ) : (
          <p className="po-m ws-printer__line">{line}</p>
        )}
      </div>
    </div>
  );
}

function Notice({ item }: { item: RenderAnnouncement }) {
  const title = item.titleEn || item.title;
  const body = item.bodyEn || item.body;
  const size = fitSize([title], NOTICE_WIDTH - 72, 168);
  const long = size < SMALLEST_TITLE;
  return (
    <div className="ws-notice">
      <p className="po-m">Notice</p>
      <p className={long ? 'po-k ws-title--long' : 'po-k'} style={{ fontSize: `${long ? LONG_TITLE : size}px` }}>
        {title}
      </p>
      <div className="po-m ws-notice__body">
        {body.trim() !== '' && <RichText format={item.bodyFormat} text={body} css={item.bodyCss} />}
      </div>
    </div>
  );
}

function NextDay({ data, width }: { data: RenderData; width: number }) {
  const { current, upcoming } = openDaysAt(data.openDays, data.now);
  const next = upcoming.at(0);
  const at = (instant: string) => wallTime(instant, data.timeZone);
  const text = current
    ? `Open until ${timeText(at(current.endsAt), 'en')}`
    : next
      ? `${headlineDate(at(next.startsAt), 'en')} ${hoursText(at(next.startsAt), at(next.endsAt), 'en')}`
      : WORDS.en.noOpenDay;
  const following = (current ? upcoming.slice(0, 2) : upcoming.slice(1, 3)).map((day) =>
    shortDate(at(day.startsAt), 'en'),
  );
  const last = following.length > 0 ? WORDS.en.then(following) : next || current ? '' : WORDS.en.datesFollow;
  return (
    <div className="ws-next">
      <p className="po-m">{current ? WORDS.en.openDay : WORDS.en.nextOpenDay}</p>
      <p className="po-k" style={{ fontSize: `${fitSize([text], width - 90, 190)}px` }}>
        {text}
      </p>
      <p className="po-m">{last}</p>
    </div>
  );
}

const doneKey = (todo: RenderTodo) => (todo.doneAt ? `${todo.id} ${todo.doneAt}` : null);

function Todos({ data, onPrimary }: { data: RenderData; onPrimary: string }) {
  // A to-do that was just ticked off is struck through and folds up; then its row is gone for good.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const todos = (data.todos ?? []).filter((todo) => {
    const key = doneKey(todo);
    return key === null || (!data.still && !gone.has(key));
  });
  const { rows, open, more } = todoRows(todos);
  if (rows.length === 0)
    return (
      <div className="ws-todos ws-todos--none">
        <p className="po-k">
          All
          <br />
          done.
        </p>
        <LineDrawing kind="embroidery" color={onPrimary} width={1000} height={560} />
      </div>
    );
  return (
    <div className="ws-todos">
      <header>
        <p className="po-k">To do</p>
        <p className="po-k ws-todos__count">{open}</p>
      </header>
      <ul>
        {rows.map((todo) => {
          const due = dueOf(todo.dueOn, data.now, data.timeZone);
          const size = fitSize([todo.title], TITLE_WIDTH, 92);
          const long = size < SMALLEST_TITLE;
          const key = doneKey(todo);
          const states = [key && 'ws-todo--done', due && due.tone !== 'later' && `ws-todo--${due.tone}`];
          const leave = (event: AnimationEvent) => {
            // The strike and the tick animate inside the row and end earlier.
            if (key && event.target === event.currentTarget) setGone((old) => new Set(old).add(key));
          };
          return (
            <li key={todo.id} className={['ws-todo', ...states].filter(Boolean).join(' ')} onAnimationEnd={leave}>
              <i className="ws-todo__box" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M4 12.5l5.5 5.5L20 6.5" />
                </svg>
              </i>
              <p
                className={long ? 'po-k ws-todo__title ws-title--long' : 'po-k ws-todo__title'}
                style={{ fontSize: `${long ? LONG_TITLE : size}px` }}
              >
                <span>{todo.title}</span>
              </p>
              <p className="po-m ws-todo__due">
                {due?.text}
                {todo.taken && <small>taken</small>}
              </p>
            </li>
          );
        })}
      </ul>
      {more > 0 && <p className="po-k ws-todos__more">+ {more} more</p>}
    </div>
  );
}

function Column({ widget, data }: { widget: SignageWorkshopWidget; data: RenderData }) {
  const now = wallTime(data.now, data.timeZone);
  const logo = widget.logoMediaId ? data.assetUrl(widget.logoMediaId) : null;
  return (
    <div className="ws-column">
      <p className="po-k ws-column__clock">
        <span>{pad(now.hour)}</span>
        <span>{pad(now.minute)}</span>
      </p>
      <p className="po-m ws-column__day">{headlineDate(now, 'en')}</p>
      <p className="po-k ws-column__name" style={{ fontSize: `${fitSize([widget.name], NAME_LENGTH, 98)}px` }}>
        {widget.name}
      </p>
      {logo && <img src={logo} alt="" />}
    </div>
  );
}

export function WorkshopWidget({
  widget,
  data,
  width,
  height,
}: {
  widget: SignageWorkshopWidget;
  data: RenderData;
  /** Size of the block in grid units. */
  width: number;
  height: number;
}) {
  const fontReady = useDisplayFont();
  const dark = isDark(widget, wallTime(data.now, data.timeZone));
  const palette = posterPalette(widget.colors, dark);
  const printers = shownPrinters(widget.machines, data);
  const printerWidth = STAGE_WIDTH / Math.max(1, printers.length);
  const notice = noticeOf(data.announcements, data.now);
  const monitors: [string, ReactNode][] = [
    [
      'left',
      <>
        <Column widget={widget} data={data} />
        {printers.length > 0 && (
          <div className="ws-printers">
            {printers.map(({ printer, machine }) => (
              <Printer
                key={machine.machineId}
                machine={machine}
                drawing={printer.drawing}
                data={data}
                width={printerWidth}
              />
            ))}
          </div>
        )}
        <div className={printers.length > 0 ? 'ws-foot' : 'ws-foot ws-foot--full'}>
          {notice && <Notice key={notice.id} item={notice} />}
          <NextDay data={data} width={STAGE_WIDTH - (notice ? NOTICE_WIDTH : 0)} />
        </div>
      </>,
    ],
    [
      'right',
      <>
        <Todos data={data} onPrimary={palette.onPrimary} />
        <div className="ws-calendar">
          <div>
            <CalendarScene data={data} title={TITLE} languages={['en']} language="en" />
          </div>
        </div>
      </>,
    ],
  ];
  return (
    <div
      className={['po ws', dark && 'po--dark', data.still && 'ws--still'].filter(Boolean).join(' ')}
      lang="en"
      style={
        {
          ...paletteCss(palette),
          '--ws-on-secondary': textOnColor(widget.colors.secondary, palette.ink),
          '--ws-scale': Math.min(width / WIDTH, height / HEIGHT),
        } as CSSProperties
      }
    >
      {fontReady && (
        <div className="ws__sheet">
          {monitors.map(([side, content]) => (
            <section key={side} className="ws-monitor" aria-label={`${side === 'left' ? 'Left' : 'Right'} monitor`}>
              {content}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
