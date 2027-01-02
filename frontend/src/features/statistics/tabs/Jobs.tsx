import { useState } from 'react';
import type { Job, Use } from '../data';
import {
  amountText,
  bucketsOf,
  count,
  decimal,
  dimension,
  euro,
  hoursText,
  isCounted,
  isFailed,
  jobsOnly,
  measure,
  percent,
  split,
  stepOf,
  sum,
  within,
  jobsText,
} from '../compute';
import { Bars, Columns, Legend } from '../charts';
import { Board, Picture, type TabProps } from '../Board';
import { Dots, Keys, Marks, People, placeOf, Rows, timeAxis, wideScale } from '../forms';
import { Change, compareName, Panel, Part, useNarrow } from '../parts';
import { useStats } from '../store';
import { JobsLink } from '../JobsLink';

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return !sorted.length ? 0 : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const LENGTHS = [
  ['< ½', 0, 0.5],
  ['½–1', 0.5, 1],
  ['1–2', 1, 2],
  ['2–4', 2, 4],
  ['4–8', 4, 8],
  ['8–16', 8, 16],
  ['> 16', 16, Infinity],
] as const;
const PRICES = [
  ['< 1', 0, 1],
  ['1–2', 1, 2],
  ['2–5', 2, 5],
  ['5–10', 5, 10],
  ['10–20', 10, 20],
  ['> 20', 20, Infinity],
] as const;
/** Grams, pieces and metres each on their own. */
const lostIn = (uses: Use[], unitOf: (type: string) => string) => {
  const units = new Map<string, number>();
  for (const use of uses) if (use.lost) units.set(unitOf(use.type), (units.get(unitOf(use.type)) ?? 0) + use.lost);
  return [...units].map(([unit, value]) => amountText(value, unit)).join(', ') || 'None';
};
export function Jobs({ figure, pick }: TabProps) {
  const { data, now, then, shift, range, compare, filter, periodName } = useStats();
  const [chosen, setChosen] = useState(figure ?? 'jobs');
  const [picked, setPicked] = useState<string | undefined>(pick);
  const narrow = useNarrow();
  const jobsBy = measure('jobs');
  const people = measure('people');
  const length = measure('length');
  const price = measure('average');
  const failure = measure('failure');
  const step = stepOf(range);
  const buckets = bucketsOf(range, step, data);
  const tile = (by: typeof jobsBy) => ({
    value: by.format(by.value(now)),
    change: <Change by={by} now={by.value(now)} then={then && by.value(then)} suffix={false} />,
  });
  const figures = [
    { id: 'jobs', group: 'How many', label: 'Jobs', ...tile(jobsBy) },
    { id: 'people', group: 'How many', label: 'People and pricing groups', ...tile(people) },
    { id: 'length', group: 'Per machine', label: 'Average length', ...tile(length) },
    { id: 'price', group: 'Per machine', label: 'Average price', ...tile(price) },
    { id: 'failure', group: 'Per machine', label: 'Failed jobs', ...tile(failure) },
  ];
  const perMachine = ['length', 'price', 'failure'];
  const choose = (id: string) => {
    setChosen(id);
    if (!perMachine.includes(chosen) || !perMachine.includes(id)) setPicked(undefined);
  };
  const board = { tab: 'jobs', figures, chosen, onChoose: choose, onPick: setPicked };
  if (chosen === 'jobs') {
    const at = buckets.findIndex((item) => item.key === picked);
    const bucket = buckets[at];
    const part = bucket ? within(now, bucket) : now;
    const before = then && buckets.map((item) => within(then, item, shift).jobs.length);
    const values = buckets.map((item) => within(now, item).jobs.length);
    return (
      <Board
        {...board}
        picture={
          <Picture
            title={`Jobs per ${step}`}
            legend={
              before ? (
                <Legend
                  items={[periodName]}
                  before={compareName(compare)}
                  events={buckets.some((item) => item.events.length)}
                />
              ) : undefined
            }
            data={{
              head: ['Period', 'Jobs', ...(before ? [compareName(compare)] : [])],
              rows: buckets.map((item, index) => [item.title, values[index], ...(before ? [before[index]] : [])]),
            }}
            format={count}
          >
            <Columns
              label={`Jobs per ${step}`}
              labels={buckets.map((item) => item.label)}
              titles={buckets.map((item) => item.title)}
              series={[{ name: 'Jobs', values }]}
              format={count}
              compare={before ?? undefined}
              compareName={compareName(compare)}
              closed={buckets.map((item) => item.closed)}
              events={buckets.map((item) => item.events)}
              selected={at < 0 ? null : at}
              onSelect={(index) => setPicked(index === null ? undefined : buckets[index].key)}
            />
          </Picture>
        }
        panel={
          <Panel title={bucket ? bucket.title : periodName}>
            <div className="st-big">
              <strong>{jobsText(part.jobs.length)}</strong>
              <Change
                by={jobsBy}
                now={part.jobs.length}
                then={then && (bucket ? within(then, bucket, shift) : then).jobs.length}
              />
            </div>
            <Part title="What was made">
              <Bars
                limit={6}
                rows={split(part, dimension('process'), jobsBy).map((item) => ({
                  key: item.key,
                  name: item.name,
                  value: item.value,
                  text: count(item.value),
                  on: filter.process?.includes(item.key),
                }))}
                onPick={(item) => narrow('process', item.key)}
                hint={(item) => (item.on ? 'Remove this filter' : `Show only ${item.name}`)}
              />
            </Part>
            <JobsLink count={part.jobs.length} from={bucket?.from} to={bucket?.to} />
          </Panel>
        }
      />
    );
  }
  if (chosen === 'people') {
    const groups = split(now, dimension('group'), jobsBy);
    const row = groups.find((item) => item.key === picked) ?? [...groups].sort((a, b) => b.value - a.value)[0];
    const before = then && split(then, dimension('group'), jobsBy);
    const often = new Map<number, number>();
    for (const job of row?.data.jobs ?? [])
      if (job.person !== null) often.set(job.person, (often.get(job.person) ?? 0) + 1);
    const times = [...often.values()];
    const sizes = (jobs: Job[]) => {
      const each = new Map<number, number>();
      for (const job of jobs) if (job.person !== null) each.set(job.person, (each.get(job.person) ?? 0) + 1);
      const values = [...each.values()];
      return [values.filter((value) => value > 2).length, values.filter((value) => value < 3).length];
    };
    const most = Math.max(...groups.map((item) => people.value(item.data)));
    return (
      <Board
        {...board}
        picture={
          <Picture
            title="Jobs by pricing group"
            note={people.hint}
            legend={
              <Keys
                items={[
                  ['dot', 'A person with 3 jobs or more'],
                  ['dot', 'A person with 1 or 2 jobs', 'var(--st-soft)'],
                ]}
              />
            }
            data={{
              head: ['Pricing group', 'Jobs', 'People', 'Average price €'],
              rows: groups.map((item) => [item.name, item.value, people.value(item.data), price.value(item.data)]),
            }}
            format={(value, column) => (column === 3 ? euro(value) : count(value))}
          >
            <Rows
              selected={row?.key}
              onSelect={setPicked}
              rows={groups.map((item) => {
                const [many, few] = sizes(item.data.jobs);
                return {
                  id: item.key,
                  name: item.name,
                  sub: `${count(people.value(item.data))} people`,
                  text: `${jobsText(item.value)}`,
                  change: (
                    <Change
                      by={jobsBy}
                      now={item.value}
                      then={before ? (before.find((old) => old.key === item.key)?.value ?? 0) : null}
                      suffix={false}
                    />
                  ),
                  draw: (
                    <People
                      most={most}
                      kinds={[
                        { count: many, size: 1, color: 'var(--st-solo)' },
                        { count: few, size: 1, color: 'var(--st-soft)' },
                      ]}
                    />
                  ),
                };
              })}
            />
          </Picture>
        }
        panel={
          row ? (
            <Panel title={row.name} meta={`${percent((row.value / now.jobs.length) * 100)} of all jobs`}>
              <div className="st-big">
                <strong>{count(people.value(row.data))} people</strong>
                <span className="st-change">{decimal(sum(times) / Math.max(1, often.size))} jobs each on average</span>
              </div>
              <Part title="How many jobs a person had">
                <Columns
                  label="People by number of jobs"
                  labels={['1', '2', '3–5', '6+']}
                  series={[
                    {
                      name: 'People',
                      values: [
                        times.filter((time) => time === 1).length,
                        times.filter((time) => time === 2).length,
                        times.filter((time) => time > 2 && time < 6).length,
                        times.filter((time) => time > 5).length,
                      ],
                    },
                  ]}
                  format={count}
                  height={140}
                />
              </Part>
              <Part title="Machines">
                <Bars
                  limit={4}
                  rows={split(row.data, dimension('machine'), jobsBy).map((item) => ({
                    key: item.key,
                    name: item.name,
                    value: item.value,
                    text: count(item.value),
                  }))}
                />
              </Part>
            </Panel>
          ) : (
            <Panel title="People">{null}</Panel>
          )
        }
      />
    );
  }
  const by = chosen === 'length' ? length : chosen === 'price' ? price : failure;
  const counts = (job: Job) =>
    chosen === 'length' ? job.outcome === 'Successful' : chosen === 'price' ? job.charged > 0 : isCounted(job);
  const rows = data.machines
    .map((machine) => {
      const own = now.jobs.filter((job) => job.machine === machine.id);
      const old = then?.jobs.filter((job) => job.machine === machine.id);
      return {
        ...machine,
        own,
        counted: own.filter(counts),
        value: by.value(jobsOnly(data, own)),
        before: old?.some(counts) ? by.value(jobsOnly(data, old)) : null,
      };
    })
    .filter((row) => row.counted.length)
    .sort((a, b) => b.value - a.value);
  const row = rows.find((item) => item.id === picked) ?? rows[0];
  const amounts = row ? row.counted.map((job) => (chosen === 'length' ? job.hours : job.charged)) : [];
  const bins = chosen === 'length' ? LENGTHS : PRICES;
  const failed = row ? row.own.filter(isFailed) : [];
  const valueOf = (job: Job) => (chosen === 'length' ? job.hours : job.charged);
  const scale =
    chosen === 'failure' || !rows.length
      ? null
      : wideScale(
          rows.flatMap((item) => item.counted.map(valueOf)),
          chosen === 'length' ? [0.1, 0.25, 0.5, 1, 2, 4, 8, 16, 32, 64] : [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100],
          (value) =>
            chosen === 'length'
              ? value < 1
                ? `${Math.round(value * 60)} min`
                : `${value} h`
              : value < 1
                ? `${value * 100} ct`
                : `€${value}`,
        );
  return (
    <Board
      {...board}
      picture={
        <Picture
          title={`${by.label} per machine`}
          note={scale ? `${by.hint} Small values get more room on the scale.` : by.hint}
          legend={
            <Keys
              items={
                scale
                  ? [
                      ['dot', 'One job'],
                      ['mean', 'Average'],
                    ]
                  : [
                      ['bad', 'Failed or partly failed'],
                      ['fine', 'Other jobs'],
                    ]
              }
            />
          }
          data={{
            head: ['Machine', by.label, 'Jobs', ...(chosen === 'failure' ? [] : ['Median'])],
            rows: rows.map((item) => [
              item.name,
              item.value,
              item.counted.length,
              ...(chosen === 'failure'
                ? []
                : [median(item.counted.map((job) => (chosen === 'length' ? job.hours : job.charged)))]),
            ]),
          }}
          format={(value, column) => (column === 2 ? count(value) : by.format(value))}
        >
          <Rows
            selected={row?.id}
            onSelect={setPicked}
            axis={scale ? scale.axis : timeAxis(range)}
            rows={rows.map((item) => ({
              id: item.id,
              name: item.name,
              sub: `${jobsText(item.counted.length)}`,
              text: by.format(item.value),
              change: <Change by={by} now={item.value} then={item.before} suffix={false} />,
              draw: scale ? (
                <Dots values={item.counted.map(valueOf)} place={scale.place} average={item.value} />
              ) : (
                <Marks
                  fine={item.counted.filter((job) => !isFailed(job)).map((job) => placeOf(range, job.day, job.start))}
                  failed={item.counted.filter(isFailed).map((job) => placeOf(range, job.day, job.start))}
                />
              ),
            }))}
          />
        </Picture>
      }
      panel={
        !row ? (
          <Panel title={by.label}>{null}</Panel>
        ) : (
          <Panel title={row.name} meta={row.processName}>
            <div className="st-big">
              <strong>{by.format(row.value)}</strong>
              <Change by={by} now={row.value} then={row.before} />
            </div>
            {chosen === 'failure' ? (
              <>
                <Part title="With which material">
                  {failed.length ? (
                    <Bars
                      rows={split(jobsOnly(data, failed), dimension('material'), jobsBy).map((item) => ({
                        key: item.key,
                        name: item.name,
                        value: item.value,
                        text: `${item.value} of ${failed.length}`,
                      }))}
                    />
                  ) : (
                    <p className="st-quiet">No job failed.</p>
                  )}
                </Part>
                <dl className="st-facts">
                  <dt>Time lost</dt>
                  <dd>
                    {hoursText(
                      sum(
                        failed
                          .flatMap((job) => job.runs)
                          .filter(isFailed)
                          .map((run) => run.hours),
                      ),
                    )}
                  </dd>
                  <dt>Material lost</dt>
                  <dd>
                    {lostIn(
                      failed.flatMap((job) => job.uses),
                      data.unitOf,
                    )}
                  </dd>
                </dl>
                <JobsLink
                  count={failed.length}
                  what="failed jobs"
                  machine={row.id}
                  outcome={['failed', 'partial_failure']}
                />
              </>
            ) : (
              <>
                <Part title={chosen === 'length' ? 'Jobs by length in hours' : 'Jobs by price in €'}>
                  <Columns
                    label={`Jobs by ${chosen}`}
                    labels={bins.map(([name]) => name)}
                    series={[
                      {
                        name: 'Jobs',
                        values: bins.map(
                          ([, from, to]) => amounts.filter((value) => value >= from && value < to).length,
                        ),
                      },
                    ]}
                    format={count}
                    height={140}
                  />
                </Part>
                <dl className="st-facts">
                  <dt>Half of the jobs are below</dt>
                  <dd>{by.format(median(amounts))}</dd>
                  <dt>{chosen === 'length' ? 'Longest' : 'Most expensive'}</dt>
                  <dd>{by.format(Math.max(...amounts))}</dd>
                  {chosen === 'price' && (
                    <>
                      <dt>Machine time in it</dt>
                      <dd>{percent((sum(row.counted.map((job) => job.time)) / sum(amounts)) * 100)}</dd>
                    </>
                  )}
                </dl>
                {chosen === 'price' ? (
                  <Part title="Average by pricing group">
                    <Bars
                      rows={split(jobsOnly(data, row.counted), dimension('group'), price).map((item) => ({
                        key: item.key,
                        name: item.name,
                        value: item.value,
                        text: euro(item.value),
                      }))}
                    />
                  </Part>
                ) : (
                  <Part title="Average by material">
                    <Bars
                      limit={4}
                      rows={split(jobsOnly(data, row.counted), dimension('material'), length).map((item) => ({
                        key: item.key,
                        name: item.name,
                        value: item.value,
                        text: hoursText(item.value),
                      }))}
                    />
                  </Part>
                )}
                <JobsLink
                  count={chosen === 'length' ? row.counted.length : row.own.length}
                  machine={row.id}
                  outcome={chosen === 'length' ? ['successful'] : undefined}
                />
              </>
            )}
          </Panel>
        )
      }
    />
  );
}
