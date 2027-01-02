import { useMemo, useState } from 'react';
import { Button, IconButton } from '@carbon/react';
import { ChevronLeft, ChevronRight } from '@carbon/icons-react';
import { addDays, dayMonthLabel, weekOf, weekStart } from '../period';
import { at, daysOf, weekdayOf } from '../data';
import {
  bucketsOf,
  busyWhileOpen,
  clock,
  count,
  decimal,
  dimension,
  hoursText,
  machinesText,
  measure,
  ofMachine,
  openText,
  percent,
  printersAtOnce,
  stepOf,
  sum,
  WEEKDAYS,
  within,
} from '../compute';
import { Bars, Columns, Heat, Legend } from '../charts';
import { Timeline } from '../Timeline';
import {
  byHour,
  dayProfile,
  daysOut,
  machinesDuring,
  openHoursOf,
  overOpenDays,
  PROFILE_FROM,
  runsIn,
  weeksOf,
} from '../runs';
import { Board, Picture, type TabProps } from '../Board';
import { Course, Days, Keys, OpenDayCourse, Rows, timeAxis } from '../forms';
import { Change, compareName, Panel, Part } from '../parts';
import { useStats } from '../store';
import { useSay } from '../report/mode';
import { JobsLink } from '../JobsLink';

export function Machines({ go, figure, pick }: TabProps) {
  const { data, now, then, shift, range, compare, filter, periodName, seesVisitors } = useStats();
  const { today } = data;
  const [chosen, setChosen] = useState(figure ?? 'timeline');
  const [picked, setPicked] = useState(pick);
  const say = useSay();
  const hours = measure('hours');
  const rows = useMemo(
    () =>
      data.machines
        .filter(
          (item) =>
            (!item.retired || now.runs.some((run) => run.machine === item.id)) &&
            (!filter.machine?.length || filter.machine.includes(item.id)) &&
            (!filter.process?.length || filter.process.includes(item.process)),
        )
        .map((item) => {
          const own = ofMachine(now, item.id);
          const old = then && ofMachine(then, item.id);
          return {
            ...item,
            own,
            ran: hours.value(own),
            ranBefore: old && hours.value(old),
            busy: busyWhileOpen(item.id, now),
            while: overOpenDays(data, own.runs),
            out: daysOut(data, item.id, range),
          };
        }),
    [data, now, then, range, filter, hours],
  );
  const printers = useMemo(() => printersAtOnce(now), [now]);
  const printersThen = useMemo(() => then && printersAtOnce(then), [then]);
  const total = sum(now.days.map((day) => day.to - day.from));
  // The week the timeline opens with: the last one with an open day, or the day another page sent.
  const lastOpen = now.days[now.days.length - 1]?.day ?? range.from;
  const [days, setDays] = useState<string[]>(() =>
    (figure ?? 'timeline') === 'timeline' && pick ? [pick] : weekOf(lastOpen),
  );
  const shown =
    days[0] >= weekStart(range.from) && days[days.length - 1] <= addDays(weekStart(range.to), 6)
      ? days
      : weekOf(lastOpen);
  const over = useMemo(() => overOpenDays(data, now.runs), [data, now]);
  const all = over.open + over.around + over.closed;
  const grid = useMemo(() => byHour(now.runs), [now]);
  const peak = grid
    .flatMap((row, weekday) => row.map((value, hour) => ({ weekday, hour, value })))
    .sort((a, b) => b.value - a.value)[0];
  const among = useMemo(() => new Set(now.runs), [now]);
  const shownRuns = runsIn(data, shown[0], shown[shown.length - 1], among);
  const figures = [
    {
      id: 'timeline',
      group: 'When',
      label: 'Timeline',
      value: `${count(shownRuns.length)} ${shownRuns.length === 1 ? 'run' : 'runs'}`,
      change: (
        <span className="st-change">
          {shown.length === 1 ? dayMonthLabel(shown[0]) : `${dayMonthLabel(shown[0])} – ${dayMonthLabel(shown[6])}`}
        </span>
      ),
    },
    {
      id: 'clock',
      group: 'When',
      label: 'By weekday and hour',
      value: all ? `${WEEKDAYS[peak.weekday].slice(0, 3)} ${clock(peak.hour)}` : '–',
      change: <span className="st-change">most machines running</span>,
    },
    {
      id: 'open',
      group: 'When',
      label: 'During open days',
      value: percent(all ? (over.open / all) * 100 : 0),
      change: <span className="st-change">of the running time</span>,
    },
    {
      id: 'hours',
      group: 'How much',
      label: 'Running time',
      value: hours.format(hours.value(now)),
      change: <Change by={hours} now={hours.value(now)} then={then && hours.value(then)} suffix={false} />,
    },
    {
      id: 'out',
      group: 'How much',
      label: 'Days out of order',
      value: count(sum(rows.map((row) => row.out))),
      change: <span className="st-change">{machinesText(rows.filter((row) => row.out).length)}</span>,
    },
    {
      id: 'free',
      group: 'How much',
      label: 'No printer free',
      value: percent(printers.noneFree),
      change: (
        <Change
          by={measure('failure')}
          now={printers.noneFree}
          then={printersThen && printersThen.noneFree}
          suffix={false}
        />
      ),
    },
  ];
  const perMachine = ['open', 'hours', 'out'];
  const choose = (id: string) => {
    setChosen(id);
    if (!perMachine.includes(chosen) || !perMachine.includes(id)) setPicked(undefined);
  };
  const board = { tab: 'machines', figures, chosen, onChoose: choose, onPick: setPicked };
  const long = (day: string) => `${WEEKDAYS[weekdayOf(day)]}, ${dayMonthLabel(day)} ${day.slice(0, 4)}`;
  if (chosen === 'timeline') {
    const one = shown.length === 1;
    const move = (by: number) => {
      setPicked(undefined);
      setDays(one ? [addDays(shown[0], by)] : weekOf(addDays(shown[0], by * 7)));
    };
    const first = weekStart(range.from);
    const last = addDays(weekStart(range.to), 6);
    const runs = shownRuns;
    const run = runs.find((item) => item.id === picked);
    const opens = shown.flatMap((day) => data.openOn(day) ?? []);
    const open = one ? opens[0] : undefined;
    const during = open ? machinesDuring(data, open) : [];
    return (
      <Board
        {...board}
        picture={
          <Picture
            title={
              one ? long(shown[0]) : `${dayMonthLabel(shown[0])} – ${dayMonthLabel(shown[6])} ${shown[6].slice(0, 4)}`
            }
            when="When the machines ran"
            hint={one ? 'Select a run to see it.' : 'Select a run to see it, or a day to look at it alone.'}
            actions={
              <>
                {one && (
                  <Button
                    kind="ghost"
                    size="md"
                    onClick={() => {
                      setPicked(undefined);
                      setDays(weekOf(shown[0]));
                    }}
                  >
                    Whole week
                  </Button>
                )}
                <IconButton
                  kind="ghost"
                  size="md"
                  align="bottom"
                  label="Earlier"
                  disabled={shown[0] <= first}
                  onClick={() => move(-1)}
                >
                  <ChevronLeft />
                </IconButton>
                <IconButton
                  kind="ghost"
                  size="md"
                  align="bottom"
                  label="Later"
                  disabled={shown[shown.length - 1] >= last}
                  onClick={() => move(1)}
                >
                  <ChevronRight />
                </IconButton>
              </>
            }
            legend={
              <ul className="st-legend">
                <li>
                  <i style={{ background: 'var(--st-solo)' }} />
                  {say('Run')}
                </li>
                <li>
                  <i style={{ background: 'var(--st-3)' }} />
                  {say('Failed')}
                </li>
                <li>
                  <i className="st-time__key" />
                  {say('Open day')}
                </li>
                <li>
                  <i className="st-heat__none" />
                  {say('Out of order')}
                </li>
              </ul>
            }
            data={{
              head: ['Machine', 'Day', 'Start', 'Hours', 'Outcome', 'Hours while open'],
              rows: runs.map((item) => [
                dimension('machine').name(item.machine, data),
                item.day,
                clock(item.start),
                item.hours,
                item.outcome,
                overOpenDays(data, [item]).open,
              ]),
            }}
            format={(value) => value.toFixed(1)}
          >
            <Timeline
              days={shown}
              machines={rows}
              selected={run?.id}
              onRun={(item) => setPicked(item.id)}
              onDay={(day) => {
                setPicked(undefined);
                setDays([day]);
              }}
            />
          </Picture>
        }
        panel={
          run ? (
            <Panel title={dimension('machine').name(run.machine, data)} meta={`${long(run.day)}, ${clock(run.start)}`}>
              <div className="st-big">
                <strong>{hoursText(run.hours)}</strong>
                <span className="st-change">
                  until {clock(run.start + run.hours)}
                  {run.to >= at(run.day, 24) ? ', another day' : ''}
                </span>
              </div>
              <dl className="st-facts">
                <dt>While the lab was open</dt>
                <dd>{hoursText(overOpenDays(data, [run]).open)}</dd>
                <dt>Outcome</dt>
                <dd>{run.outcome}</dd>
                {run.job && (
                  <>
                    <dt>Material</dt>
                    <dd>
                      {dimension('material')
                        .of(run.job)
                        .map((key) => dimension('material').name(key, data))
                        .join(', ')}
                    </dd>
                    <dt>Charged for the job</dt>
                    <dd>{measure('charged').format(run.job.charged)}</dd>
                  </>
                )}
              </dl>
              {run.job && (
                <JobsLink count={1} search={run.job.id} from={run.job.day} to={run.job.day} machine={run.job.machine} />
              )}
              <Button kind="tertiary" size="md" onClick={() => setPicked(undefined)}>
                {one ? 'Back to the day' : 'Back to the week'}
              </Button>
            </Panel>
          ) : one ? (
            <Panel
              title={open ? 'Open day' : 'No open day'}
              meta={
                open
                  ? `${openText(open)}${seesVisitors ? `, ${count(open.visitors)} visits` : ''}`
                  : `${runs.length} runs`
              }
            >
              {open && (
                <Part title="Running while open">
                  {during.length ? (
                    <Bars
                      rows={during.map((item) => ({
                        key: item.id,
                        name: item.name,
                        value: item.hours,
                        text: percent((item.hours / (open.to - open.from)) * 100),
                        note: hoursText(item.hours),
                      }))}
                    />
                  ) : (
                    <p className="st-quiet">No machine ran.</p>
                  )}
                </Part>
              )}
              {open && seesVisitors && (
                <Button kind="tertiary" size="md" onClick={() => go('visitors', 'each', open.day)}>
                  Visitors of this day
                </Button>
              )}
            </Panel>
          ) : (
            <Panel title="Open days this week" meta={`${opens.length} open days, ${runs.length} runs`}>
              {opens.length ? (
                <ul className="st-lined">
                  {opens.map((item) => {
                    const ran = machinesDuring(data, item);
                    return (
                      <li key={item.day}>
                        <button type="button" onClick={() => setDays([item.day])}>
                          <strong>
                            {WEEKDAYS[item.weekday]}, {openText(item)}
                          </strong>
                          <small>
                            {machinesText(ran.length)}, {hoursText(sum(ran.map((entry) => entry.hours)))} while open
                            {seesVisitors ? `, ${count(item.visitors)} visits` : ''}
                          </small>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="st-quiet">The lab was closed this week.</p>
              )}
            </Panel>
          )
        }
      />
    );
  }
  if (chosen === 'clock') {
    const machine = rows.find((item) => item.id === picked);
    const own = machine ? byHour(machine.own.runs) : grid;
    const open = openHoursOf(now);
    const weeks = weeksOf(range);
    const value = (hoursRun: number) => (machine ? Math.min(100, (hoursRun / weeks) * 100) : hoursRun / weeks);
    const format = (number: number) => (machine ? percent(number) : decimal(number));
    const list = Array.from({ length: 24 }, (_, hour) => hour);
    return (
      <Board
        {...board}
        picture={
          <Picture
            title={machine ? `When ${machine.name} runs` : 'Machines running at once'}
            note={`${machine ? 'Share of the weeks it ran in that hour' : 'Average over the weeks of the period'}. Underlined hours are open days.`}
            data={{
              head: ['Weekday', ...list.map((hour) => clock(hour))],
              rows: WEEKDAYS.map((name, weekday) => [name, ...list.map((hour) => value(own[weekday][hour]))]),
            }}
            format={format}
          >
            <Heat
              label="Running machines by weekday and hour"
              rows={WEEKDAYS}
              columns={list.map(String)}
              cells={WEEKDAYS.flatMap((name, weekday) =>
                list.map((hour) => {
                  const number = value(own[weekday][hour]);
                  return {
                    key: `${weekday}-${hour}`,
                    row: weekday,
                    column: hour,
                    value: number,
                    mark: open.has(`${weekday}-${hour}`),
                    text: machine ? String(Math.round(number)) : number < 0.05 ? '' : number.toFixed(1),
                    title: `${name} ${clock(hour)}, ${format(number)}${open.has(`${weekday}-${hour}`) ? ', open day' : ''}`,
                  };
                }),
              )}
            />
          </Picture>
        }
        panel={
          <Panel title="Machine" meta="Choose one to see when it runs.">
            <ul className="st-lined">
              <li>
                <button type="button" aria-current={!machine || undefined} onClick={() => setPicked(undefined)}>
                  All machines
                </button>
              </li>
              {[...rows]
                .sort((a, b) => b.ran - a.ran)
                .map((item) => {
                  const mine = byHour(item.own.runs);
                  const top = mine
                    .flatMap((row, weekday) => row.map((number, hour) => ({ number, weekday, hour })))
                    .sort((a, b) => b.number - a.number)[0];
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-current={machine?.id === item.id || undefined}
                        onClick={() => setPicked(item.id)}
                      >
                        {item.name}
                        <small>
                          {top.number ? `Mostly ${WEEKDAYS[top.weekday]} around ${clock(top.hour)}` : 'Did not run'}
                        </small>
                      </button>
                    </li>
                  );
                })}
            </ul>
          </Panel>
        }
      />
    );
  }
  if (chosen === 'free') {
    const cells = Object.entries(printers.full).map(([key, [none, all]]) => {
      const [weekday, hour] = key.split('-').map(Number);
      return { key, weekday, hour, value: (none / all) * 100 };
    });
    const open = [...new Set(cells.map((item) => item.hour))].sort((a, b) => a - b);
    const weekdays = [...new Set(cells.map((item) => item.weekday))].sort();
    const cell = cells.find((item) => item.key === picked) ?? [...cells].sort((a, b) => b.value - a.value)[0];
    return (
      <Board
        {...board}
        picture={
          <Picture
            title="How often no 3D printer was free"
            note="Counts every printer, whatever the filters say. A printer that is out of order is not free."
            data={{
              head: ['Weekday', ...open.map((hour) => clock(hour))],
              rows: weekdays.map((weekday) => [
                WEEKDAYS[weekday],
                ...open.map(
                  (hour) => cells.find((item) => item.weekday === weekday && item.hour === hour)?.value ?? 'closed',
                ),
              ]),
            }}
            format={percent}
          >
            <Heat
              label="Share of time without a free printer"
              selected={cell?.key}
              onSelect={setPicked}
              rows={weekdays.map((weekday) => WEEKDAYS[weekday])}
              columns={open.map((hour) => clock(hour))}
              cells={cells.map((item) => ({
                key: item.key,
                row: weekdays.indexOf(item.weekday),
                column: open.indexOf(item.hour),
                value: item.value,
                text: `${count(item.value)} %`,
                title: `${WEEKDAYS[item.weekday]} ${clock(item.hour)}, no free printer ${percent(item.value)} of the time`,
              }))}
            />
          </Picture>
        }
        panel={
          <Panel
            title="Do we need another printer?"
            meta={cell && `${WEEKDAYS[cell.weekday]}, ${clock(cell.hour)}: ${percent(cell.value)}`}
          >
            <div className="st-big">
              <strong>{count(printers.hours)} h</strong>
              <span className="st-change">of {count(total)} open hours without a free printer</span>
            </div>
            <Part title="Printers running at once">
              <Bars
                rows={printers.running.map((value, index) => ({
                  key: String(index),
                  name: index ? `${index} running` : 'None',
                  value,
                  text: percent(value),
                }))}
              />
            </Part>
          </Panel>
        }
      />
    );
  }
  const looks = {
    hours: {
      title: 'Running time per machine',
      value: (row: (typeof rows)[0]) => row.ran,
      text: (row: (typeof rows)[0]) => hoursText(row.ran),
    },
    open: {
      title: 'Running time and open days',
      value: (row: (typeof rows)[0]) => {
        return row.ran ? (row.while.open / row.ran) * 100 : 0;
      },
      text: (row: (typeof rows)[0]) => percent(row.ran ? (row.while.open / row.ran) * 100 : 0),
    },
    out: {
      title: 'Days out of order or in maintenance',
      value: (row: (typeof rows)[0]) => row.out,
      text: (row: (typeof rows)[0]) => (row.out ? `${row.out} days` : '–'),
    },
  };
  const look = looks[chosen as keyof typeof looks];
  const sorted = [...rows].sort((a, b) => (chosen === 'open' ? b.ran - a.ran : look.value(b) - look.value(a)));
  const row = rows.find((item) => item.id === picked) ?? sorted[0];
  if (!row)
    return (
      <Board
        {...board}
        picture={
          <Picture title={look.title}>
            <p className="st-quiet">No machine matches the filters.</p>
          </Picture>
        }
        panel={<Panel title="Machine">{null}</Panel>}
      />
    );
  const buckets = bucketsOf(range, stepOf(range), data);
  const outagesIn = (id: string) => data.outagesOf(id).filter(({ from, to }) => to >= range.from && from <= range.to);
  const outages = outagesIn(row.id);
  const split_ = row.while;
  const openPer = (weekday: number) =>
    sum(now.days.filter((day) => day.weekday === weekday).map((day) => day.to - day.from));
  const current = outages.find(({ to }) => to >= today);
  const courses = new Map(
    sorted.map((item) => [
      item.id,
      {
        now: buckets.map((bucket) => hours.value(within(item.own, bucket))),
        then: then && buckets.map((bucket) => hours.value(within(ofMachine(then, item.id), bucket, shift))),
      },
    ]),
  );
  const highest = Math.max(...[...courses.values()].flatMap((item) => [...item.now, ...(item.then ?? [])]));
  const profiles = new Map(
    chosen === 'open' ? sorted.map((item) => [item.id, dayProfile(data, item.own.runs, now.days)]) : [],
  );
  const fullest = Math.max(0.01, ...[...profiles.values()].flat().map((item) => item.open + item.around));
  const ranOn = (item: typeof row) => new Set(item.own.runs.flatMap(daysOf));
  const draw = (item: typeof row) =>
    chosen === 'hours' ? (
      <Course
        buckets={buckets}
        range={range}
        values={courses.get(item.id)!.now}
        before={courses.get(item.id)!.then}
        top={highest}
        format={hoursText}
        names={[periodName, compareName(compare)]}
      />
    ) : chosen === 'open' ? (
      <OpenDayCourse hours={profiles.get(item.id)!} top={fullest} from={PROFILE_FROM} />
    ) : (
      <Days range={range} ran={ranOn(item)} out={outagesIn(item.id)} />
    );
  const longest =
    chosen === 'open'
      ? now.days
          .map((day) => ({ day, hours: machinesDuring(data, day).find((item) => item.id === row.id)?.hours ?? 0 }))
          .filter((item) => item.hours > 0)
          .sort((a, b) => b.hours - a.hours || b.day.day.localeCompare(a.day.day))
          .slice(0, 3)
      : [];
  return (
    <Board
      {...board}
      picture={
        <Picture
          title={look.title}
          note={
            chosen === 'open'
              ? `An average open day and the night after it: on how many of the ${now.days.length} open days the machine ran in each hour.`
              : chosen === 'hours'
                ? `Hours per ${stepOf(range)}, all machines on the same scale.`
                : undefined
          }
          legend={
            chosen === 'open' ? (
              <Legend items={['While open', 'Before and after']} />
            ) : chosen === 'hours' ? (
              <Legend items={[periodName]} before={then ? compareName(compare) : undefined} />
            ) : (
              <Keys
                items={[
                  ['bad', 'Out of order'],
                  ['soft', 'Ran that day'],
                  ['idle', 'Did not run'],
                ]}
              />
            )
          }
          data={{
            head: ['Machine', 'Hours', 'While open h', 'In use while open %', 'Days out'],
            rows: sorted.map((item) => [item.name, item.ran, item.while.open, item.busy, item.out]),
          }}
          format={(value, column) => (column === 4 ? count(value) : value.toFixed(1))}
        >
          <Rows
            selected={row.id}
            onSelect={setPicked}
            axis={
              chosen === 'open'
                ? [0, 4, 8, 12, 16, 20].map((hour) => ({ at: hour / 24, label: `${(hour + PROFILE_FROM) % 24}:00` }))
                : timeAxis(range)
            }
            rows={sorted.map((item) => ({
              id: item.id,
              name: item.name,
              sub: item.processName,
              text: look.text(item),
              draw: draw(item),
              change:
                chosen === 'hours' ? (
                  <Change by={hours} now={item.ran} then={item.ranBefore} suffix={false} />
                ) : chosen === 'open' ? (
                  <span className="st-change">{say(`of its ${hoursText(item.ran)}`)}</span>
                ) : undefined,
            }))}
          />
        </Picture>
      }
      panel={
        <Panel title={row.name} meta={current ? `Out of use now: ${current.why}` : row.processName}>
          {chosen === 'open' ? (
            <>
              <div className="st-big">
                <strong>{percent(row.busy)}</strong>
                <span className="st-change">of the open hours it was running</span>
              </div>
              <Part title="On which open days">
                <Bars
                  rows={[...split_.weekdays]
                    .filter(([weekday]) => openPer(weekday) > 0)
                    .sort(([a], [b]) => a - b)
                    .map(([weekday, value]) => ({
                      key: String(weekday),
                      name: WEEKDAYS[weekday],
                      value: value / openPer(weekday),
                      text: percent((value / openPer(weekday)) * 100),
                      note: `${hoursText(value)} of ${count(openPer(weekday))} open hours`,
                    }))}
                />
              </Part>
              <Part title="Longest on">
                <ul className="st-lined">
                  {longest.map(({ day, hours: ran }) => (
                    <li key={day.day}>
                      <button
                        type="button"
                        onClick={() => {
                          choose('timeline');
                          setDays([day.day]);
                        }}
                      >
                        {WEEKDAYS[day.weekday]}, {dayMonthLabel(day.day)}
                        <small>
                          {hoursText(ran)} of {decimal(day.to - day.from)} open hours
                        </small>
                      </button>
                    </li>
                  ))}
                </ul>
              </Part>
              <dl className="st-facts">
                <dt>Open days it ran on</dt>
                <dd>
                  {split_.days.size} of {now.days.length}
                </dd>
                <dt>Before and after</dt>
                <dd>{hoursText(split_.around)}</dd>
                <dt>On other days</dt>
                <dd>{hoursText(split_.closed)}</dd>
              </dl>
            </>
          ) : chosen === 'out' ? (
            <>
              <div className="st-big">
                <strong>
                  {row.out} {row.out === 1 ? 'day' : 'days'}
                </strong>
                <span className="st-change">out of order or in maintenance</span>
              </div>
              <Part title="When">
                {outages.length ? (
                  <ul className="st-lined">
                    {outages.map(({ from, to, why }) => (
                      <li key={from}>
                        <strong>{why}</strong>
                        <small>
                          {dayMonthLabel(from)} – {to >= today ? 'today' : dayMonthLabel(to)}
                        </small>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="st-quiet">Usable all the time.</p>
                )}
              </Part>
            </>
          ) : (
            <>
              <div className="st-big">
                <strong>{hoursText(row.ran)}</strong>
                <Change by={hours} now={row.ran} then={row.ranBefore} />
              </div>
              <Part title={`Hours per ${stepOf(range)}`}>
                <Columns
                  label={`Hours of ${row.name}`}
                  labels={buckets.map((item) => item.label)}
                  titles={buckets.map((item) => item.title)}
                  series={[{ name: 'Running time', values: buckets.map((item) => hours.value(within(row.own, item))) }]}
                  format={hoursText}
                  closed={buckets.map((item) => item.closed)}
                  height={140}
                />
              </Part>
              <dl className="st-facts">
                <dt>Runs</dt>
                <dd>{count(row.own.runs.length)}</dd>
                <dt>Average per week</dt>
                <dd>{hoursText(row.ran / weeksOf(range))}</dd>
                <dt>Longest run</dt>
                <dd>{hoursText(Math.max(0, ...row.own.runs.map((run) => run.hours)))}</dd>
              </dl>
              <JobsLink count={row.own.jobs.length} machine={row.id} />
            </>
          )}
        </Panel>
      }
    />
  );
}
