import { dayMonthLabel } from './period';
import { at, type Machine, type Run } from './data';
import { useMemo } from 'react';
import { hoursText, isFailed, openShort, WEEKDAYS } from './compute';
import { useSay } from './report/mode';
import { runsIn } from './runs';
import { useStats } from './store';

/** Which machine ran when: a week or one day, with the open days behind the runs. */
export function Timeline({
  days,
  machines,
  selected,
  onRun,
  onDay,
}: {
  days: string[];
  machines: Machine[];
  selected?: string;
  onRun: (run: Run) => void;
  onDay: (day: string) => void;
}) {
  const { data, now } = useStats();
  const among = useMemo(() => new Set(now.runs), [now]);
  const say = useSay();
  const one = days.length === 1;
  const first = at(days[0], 0);
  const length = days.length * 24;
  const left = (time: number) => `${((time - first) / length) * 100}%`;
  const runs = runsIn(data, days[0], days[days.length - 1], among);
  const band = (from: number, to: number) => ({
    insetInlineStart: left(Math.max(first, from)),
    inlineSize: `${((Math.min(first + length, to) - Math.max(first, from)) / length) * 100}%`,
  });
  return (
    <div className="st-time">
      <div className="st-time__head">
        <span />
        <div>
          {one
            ? [0, 4, 8, 12, 16, 20].map((hour) => (
                <span key={hour} style={{ insetInlineStart: `${(hour / 24) * 100}%` }}>
                  {hour}:00
                </span>
              ))
            : days.map((day, index) => {
                const open = data.openOn(day);
                return (
                  <button
                    type="button"
                    key={day}
                    style={{ insetInlineStart: `${(index / 7) * 100}%` }}
                    onClick={() => onDay(day)}
                    title="Show this day alone"
                  >
                    <strong>
                      {say(WEEKDAYS[index].slice(0, 3))} {Number(day.slice(8))}
                    </strong>
                    <small>
                      {open
                        ? openShort(open)
                        : data.breaks.some(({ from, to }) => day >= from && day <= to)
                          ? say('Break')
                          : say('Closed')}
                    </small>
                  </button>
                );
              })}
        </div>
      </div>
      <div className="st-time__rows">
        <div className="st-time__ground" aria-hidden="true">
          <div>
            {(one ? [0, 4, 8, 12, 16, 20].map((hour) => first + hour) : days.map((day) => at(day, 0))).map((time) => (
              <i key={time} style={{ insetInlineStart: left(time) }} />
            ))}
            {days.map((day) => {
              const open = data.openOn(day);
              return open && <b key={day} style={band(at(day, open.from), at(day, open.to))} />;
            })}
          </div>
        </div>
        {machines.map((machine) => (
          <div key={machine.id} className="st-time__row">
            <span>{machine.name}</span>
            <div>
              {data
                .outagesOf(machine.id)
                .filter(({ from, to }) => to >= days[0] && from <= days[days.length - 1])
                .map(({ from, to, why }) => (
                  <em key={from} title={why} style={band(at(from, 0), at(to, 24))}>
                    {why}
                  </em>
                ))}
              {runs
                .filter((run) => run.machine === machine.id)
                .map((run) => (
                  <button
                    type="button"
                    key={run.id}
                    aria-pressed={run.id === selected}
                    className={isFailed(run) ? 'is-failed' : undefined}
                    style={band(run.from, run.to)}
                    onClick={() => onRun(run)}
                    aria-label={`${machine.name}, ${dayMonthLabel(run.day)}, ${hoursText(run.hours)}, ${run.outcome}`}
                  />
                ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
