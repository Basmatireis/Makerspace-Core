import type { SignagePosterText } from '../../../../api/generated/models';
import type { RenderData } from '../types';
import { fitSize } from './fit';
import { posterCalendar, type BreakLabel, type PosterDay } from './posterModel';
import { holidayName, hourText, textIn, WORDS, type Language } from './posterText';

// Four weeks at a glance: open days with their hours, holidays and breaks.

const WEEKDAY_WIDTH = 150;
const WEEKEND_WIDTH = 77;

const columnsWidth = ({ firstColumn, lastColumn }: BreakLabel) =>
  Array.from({ length: lastColumn - firstColumn + 1 }, (_unused, i) =>
    firstColumn + i >= 5 ? WEEKEND_WIDTH : WEEKDAY_WIDTH,
  ).reduce((sum, width) => sum + width, 0);

function dayClass(day: PosterDay) {
  const states: [boolean, string][] = [
    [day.weekend, 'weekend'],
    [day.onBreak, 'break'],
    [day.open !== null, 'open'],
    [day.past, 'past'],
    [day.today, 'today'],
  ];
  return ['po-day', ...states.flatMap(([on, name]) => (on ? [`po-day--${name}`] : []))].join(' ');
}

function DayCell({ day, row, column, language }: { day: PosterDay; row: number; column: number; language: Language }) {
  const holiday = day.holiday === null ? null : holidayName(day.holiday, language);
  const hours = day.open && [hourText(day.open.start), hourText(day.open.end)];
  const inner = day.weekend ? 57 : 126;
  return (
    <div className={dayClass(day)} style={{ gridRow: row, gridColumn: column }}>
      <span className="po-m po-day__number">{day.day}</span>
      {/* A weekend column has room for the word only below the number. */}
      {day.today && !(day.weekend && (hours || holiday)) && (
        <span className="po-m po-day__today" style={{ insetInlineStart: day.weekend ? 5 : day.day < 10 ? 53 : 72 }}>
          {WORDS[language].today}
        </span>
      )}
      {hours && (
        <div className="po-k po-day__hours" style={{ fontSize: `${fitSize(hours, inner, 118)}px` }}>
          <span>{hours[0]}</span>
          <i />
          <span>{hours[1]}</span>
        </div>
      )}
      {holiday && !hours && (
        <span
          className="po-k po-day__holiday"
          style={{
            fontSize: `${day.weekend ? fitSize([holiday], 200, 44) : fitSize(holiday.split(' '), inner - 4, 35)}px`,
          }}
        >
          {holiday}
        </span>
      )}
    </div>
  );
}

export function CalendarScene({
  data,
  title,
  languages,
  language,
}: {
  data: RenderData;
  title: SignagePosterText;
  languages: readonly Language[];
  language: Language;
}) {
  const { days, breaks } = posterCalendar(data.calendar, data.now, data.timeZone);
  const titleSize = fitSize(
    languages.map((item) => textIn(title, item)),
    832,
    210,
  );
  return (
    <div className="po-calendar">
      <p className="po-k po-title" style={{ fontSize: `${titleSize}px` }}>
        {textIn(title, language)}
      </p>
      <div className="po-calendar__grid">
        {WORDS[language].columns.map((name) => (
          <span key={name} className="po-m po-calendar__weekday">
            {name}
          </span>
        ))}
        {/* Placed explicitly, because the break names lie over the days. The first row holds the weekdays. */}
        {days.map((day, index) => (
          <DayCell
            key={day.key}
            day={day}
            row={Math.floor(index / 7) + 2}
            column={(index % 7) + 1}
            language={language}
          />
        ))}
        {breaks.map((label) => (
          <span
            key={label.name}
            className="po-k po-calendar__break"
            style={{
              gridRow: label.week + 2,
              gridColumn: `${label.firstColumn + 1} / ${label.lastColumn + 2}`,
              fontSize: `${fitSize([label.name], columnsWidth(label) - 44, 190)}px`,
            }}
          >
            {label.name}
          </span>
        ))}
      </div>
    </div>
  );
}
