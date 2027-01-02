import { useMemo, useState } from 'react';
import { WarningAlt } from '@carbon/icons-react';
import type { Use } from '../data';
import {
  amountText,
  bucketsOf,
  count,
  decimal,
  dimension,
  euro,
  isFailed,
  jobsOnly,
  measure,
  percent,
  split,
  stepOf,
  stocked,
  sum,
  type Slice,
} from '../compute';
import { Bars, Columns, Heat } from '../charts';
import { Board, Picture, type TabProps } from '../Board';
import { Blocks, Falling, Fill, Keys, Rows } from '../forms';
import { Change, Panel, Part } from '../parts';
import { useStats } from '../store';
import { ledgerOf } from '../ledger';
import { JobsLink } from '../JobsLink';

const usesOf = ({ jobs }: Slice): Use[] => jobs.flatMap((job) => job.uses);
const lastsText = (weeks: number) =>
  weeks > 26 ? 'Over half a year' : weeks < 1.5 ? 'About 1 week' : `About ${count(weeks)} weeks`;
export function Material({ figure, pick }: TabProps) {
  const { data, now, then, range, filter } = useStats();
  const [chosen, setChosen] = useState(figure ?? 'used');
  const [picked, setPicked] = useState<string | undefined>(pick);
  const cost = measure('cost');
  const step = stepOf(range);
  const buckets = bucketsOf(range, step, data);
  const all = data.types
    .filter((item) => !filter.material?.length || filter.material.includes(item.id))
    .map((item) => {
      const own = usesOf(now).filter((use) => use.type === item.id);
      const bad = own.filter((use) => use.lost > 0);
      return {
        ...item,
        own,
        bad,
        jobs: new Set(own.map((use) => use.job)).size,
        before:
          then &&
          sum(
            usesOf(then)
              .filter((use) => use.type === item.id)
              .map((use) => use.cost),
          ),
        used: sum(own.map((use) => use.amount)),
        value: sum(own.map((use) => use.cost)),
        lost: sum(bad.map((use) => use.lostCost)),
        gone: sum(bad.map((use) => use.lost)),
      };
    })
    .filter((item) => item.used > 0);
  const shelf = useMemo(() => stocked(data, filter), [data, filter]);
  const low = shelf.filter((item) => item.weeks < 4.5);
  const buy = shelf.filter((item) => item.need > 0).sort((a, b) => b.costs - a.costs);
  const shelves = chosen === 'stock' || chosen === 'buy';
  // Grams, sheets and metres do not add up, so the headline is the filament, or without any the material most was lost of.
  const filament = all.filter((item) => item.unit === 'g' && item.used > 0);
  const counted = filament.length ? filament : [...all].sort((a, b) => b.lost - a.lost).slice(0, 1);
  const wasted = sum(counted.map((item) => item.gone));
  const figures = [
    {
      id: 'used',
      group: 'Used',
      label: 'Material used',
      value: euro(sum(all.map((item) => item.value))),
      change: (
        <Change
          by={cost}
          now={sum(all.map((item) => item.value))}
          then={
            then &&
            sum(
              usesOf(then)
                .filter((use) => !filter.material?.length || filter.material.includes(use.type))
                .map((use) => use.cost),
            )
          }
          suffix={false}
        />
      ),
    },
    {
      id: 'lost',
      group: 'Used',
      label: 'Lost in failed jobs',
      value: amountText(wasted, counted[0]?.unit ?? 'g'),
      change: (
        <span className="st-change">
          {filament.length ? 'of filament' : `of ${counted[0]?.name ?? 'material'}`},{' '}
          {percent((wasted / (sum(counted.map((item) => item.used)) || 1)) * 100)} of what was used
        </span>
      ),
    },
    {
      id: 'stock',
      group: 'Stock',
      label: 'Running low',
      value: `${low.length} ${low.length === 1 ? 'article' : 'articles'}`,
      change: <span className="st-change">last about 4 weeks or less</span>,
    },
    {
      id: 'buy',
      group: 'Stock',
      label: 'To buy for 10 weeks',
      value: euro(sum(buy.map((item) => item.costs))),
      change: (
        <span className="st-change">
          {buy.length} {buy.length === 1 ? 'article' : 'articles'}
        </span>
      ),
    },
  ];
  const sorted = all.slice().sort((a, b) => (chosen === 'lost' ? b.lost - a.lost : b.value - a.value));
  const listed = chosen === 'buy' ? buy : shelf;
  const article = listed.find((item) => item.id === picked) ?? listed[0];
  const row = sorted.find((item) => item.id === picked) ?? sorted[0];
  const amount = (value: number, unit = row?.unit) => amountText(value, unit ?? '');
  const bad = row?.bad ?? [];
  const badJobs = [...new Set(bad.map((use) => use.job))];
  const failedJobs = [...new Set((row?.own ?? []).map((use) => use.job))].filter(isFailed);
  const titles: Record<string, string> = {
    used: 'Cost of the material used',
    lost: 'Material lost in failed and cancelled jobs',
    stock: 'How long the stock lasts',
    buy: 'What to buy for the next 10 open weeks',
  };
  const notes: Record<string, string> = {
    used: cost.hint,
    lost: 'The darker, the larger the share of this material that was lost. Machines and materials are sorted by kind.',
    stock:
      'At the pace of the last eight open weeks, whatever the period. What was not used in that time stands at the end.',
    buy: 'So that the stock lasts 10 open weeks and the minimum is still there. Costs at the last purchase price.',
  };
  const columns = data.machines.filter((machine) =>
    all.some((item) => item.bad.some((use) => use.job.machine === machine.id)),
  );
  const WEEKS = 26;
  const legend =
    chosen === 'stock' ? (
      <Keys
        items={[
          ['soft', 'In stock'],
          ['danger', 'Below the minimum'],
          ['mean', 'Minimum reached'],
        ]}
      />
    ) : chosen === 'buy' ? (
      <Keys
        items={[
          ['box', 'In stock'],
          ['dash', 'To buy'],
          ['mean', 'Minimum'],
        ]}
      />
    ) : undefined;
  // Machines of one kind stand together, and so do their materials; within a kind the larger loss comes first.
  const kinds = [...new Set(columns.map((item) => item.process))];
  const kindAt = (uses: Use[]) => kinds.indexOf(uses[0]?.job.process);
  const ranks = new Map(sorted.map((item, index) => [item.id, index]));
  const losing = sorted
    .filter((item) => item.lost > 0)
    .sort((a, b) => kindAt(a.bad) - kindAt(b.bad) || b.lost - a.lost);
  const drawn =
    chosen === 'used' ? (
      <Blocks
        label="Cost of the material used"
        selected={row?.id}
        onSelect={setPicked}
        blocks={sorted.map((item) => ({
          id: item.id,
          name: item.name,
          value: item.value,
          text: euro(item.value),
          note: amountText(item.used, item.unit),
          change: <Change by={cost} now={item.value} then={item.before} suffix={false} />,
        }))}
      />
    ) : chosen === 'lost' ? (
      <Heat
        tall
        label="Material lost by machine"
        onSelect={(key) => setPicked(key.split('|')[0])}
        rows={losing.map((item) => item.name)}
        notes={losing.map((item) => `${amount(item.gone, item.unit)}, ${percent((item.gone / item.used) * 100)}`)}
        ranks={losing.map((item) => ranks.get(item.id)!)}
        groups={kinds.map((kind): [string, number] => [
          dimension('process').name(kind, data),
          columns.filter((item) => item.process === kind).length,
        ])}
        columns={columns.map((item) => item.name)}
        cells={losing.flatMap((item, line) =>
          columns.map(({ id: machine, name }, column) => {
            const value = sum(item.bad.filter((use) => use.job.machine === machine).map((use) => use.lost));
            return {
              key: `${item.id}|${machine}`,
              row: line,
              column,
              value: value / item.used,
              text: value ? amount(value, item.unit) : '',
              title: `${item.name}, ${name}: ${amount(value, item.unit)}`,
            };
          }),
        )}
      />
    ) : (
      <Rows
        key={chosen}
        selected={article?.id}
        onSelect={setPicked}
        axis={
          chosen === 'stock'
            ? [0, 4, 8, 12, 16, 20].map((week) => ({
                at: week / WEEKS,
                label: week === 0 ? 'Now' : week === 20 ? '20 weeks' : String(week),
              }))
            : []
        }
        rows={listed.map((item) =>
          chosen === 'stock'
            ? {
                id: item.id,
                name: item.name,
                sub: `${amountText(item.stock, item.unit)} in stock`,
                text: !item.perWeek
                  ? 'Not used'
                  : item.weeks > WEEKS
                    ? '> 26 weeks'
                    : `${count(item.weeks)} ${Math.round(item.weeks) === 1 ? 'week' : 'weeks'}`,
                mark: item.weeks < 4.5 ? <WarningAlt size={16} aria-label="Running low" /> : undefined,
                draw: (
                  <Falling weeks={item.weeks} low={(item.stock - item.minimum) / (item.perWeek || 1e-9)} end={WEEKS} />
                ),
              }
            : {
                id: item.id,
                name: item.name,
                sub: `${amountText(item.stock, item.unit)} in stock`,
                text: amount(item.need, item.unit),
                change: <span className="st-change">{euro(item.costs)}</span>,
                draw: <Fill there={item.stock} minimum={item.minimum} target={item.stock + item.need} />,
              },
        )}
      />
    );
  const table = shelves
    ? {
        head: ['Article', 'Unit', 'In stock', 'Minimum', 'Used per open week', 'Weeks left', 'To buy', 'Costs €'],
        rows: listed.map((item) => [
          item.name,
          item.unit,
          item.stock,
          item.minimum,
          item.perWeek,
          item.perWeek ? item.weeks : 'Not used',
          item.need,
          item.costs,
        ]),
      }
    : {
        head: ['Material', 'Unit', 'Used', 'Cost €', 'Lost', 'Lost %', 'Lost €'],
        rows: sorted.map((item) => [
          item.name,
          item.unit,
          item.used,
          item.value,
          item.gone,
          (item.gone / item.used) * 100,
          item.lost,
        ]),
      };
  const uses = article && [
    ...usesOf(now).filter((use) => use.article === article.id),
    ...ledgerOf(data, range, [], {}).sales.filter((sale) => sale.article === article.id),
  ];
  const panel = shelves ? (
    !article ? (
      <Panel title={titles[chosen]}>
        <p className="st-quiet">Nothing to show.</p>
      </Panel>
    ) : (
      <Panel title={article.name} meta={`${amountText(article.stock, article.unit)} in stock`}>
        <div className="st-big">
          <strong>
            {chosen === 'buy'
              ? amount(article.need, article.unit)
              : article.perWeek
                ? lastsText(article.weeks)
                : 'Not used lately'}
          </strong>
          <span className="st-change">
            {chosen === 'buy'
              ? `costs about ${euro(article.costs)}`
              : `${amount(article.perWeek, article.unit)} used per open week`}
          </span>
        </div>
        <Part title={`Used per ${step}`}>
          <Columns
            label={`${article.name} used`}
            labels={buckets.map((item) => item.label)}
            titles={buckets.map((item) => item.title)}
            series={[
              {
                name: 'Used',
                values: buckets.map((item) =>
                  sum(uses!.filter((use) => use.day >= item.from && use.day <= item.to).map((use) => use.amount)),
                ),
              },
            ]}
            format={(value) => amount(value, article.unit)}
            closed={buckets.map((item) => item.closed)}
            height={140}
          />
        </Part>
        <dl className="st-facts">
          <dt>Minimum</dt>
          <dd>{amount(article.minimum, article.unit)}</dd>
          <dt>Minimum reached</dt>
          <dd>
            {!article.perWeek
              ? '–'
              : article.stock <= article.minimum
                ? 'Now'
                : (article.stock - article.minimum) / article.perWeek < 1.5
                  ? 'in about 1 week'
                  : `in ${count((article.stock - article.minimum) / article.perWeek)} weeks`}
          </dd>
          <dt>To buy for 10 weeks</dt>
          <dd>{article.need ? `${amount(article.need, article.unit)}, ${euro(article.costs)}` : 'Nothing'}</dd>
        </dl>
        <JobsLink
          count={now.jobs.filter((job) => job.uses.some((use) => use.article === article.id)).length}
          articles={[article.id]}
        />
      </Panel>
    )
  ) : undefined;
  return (
    <Board
      tab="material"
      figures={figures}
      chosen={chosen}
      onChoose={setChosen}
      onPick={setPicked}
      picture={
        <Picture
          title={titles[chosen]}
          when={chosen === 'stock' || chosen === 'buy' ? `Stock on ${data.today}` : undefined}
          note={notes[chosen]}
          legend={legend}
          data={table}
          format={decimal}
        >
          {drawn}
        </Picture>
      }
      panel={
        panel ??
        (!row ? (
          <Panel title={titles[chosen]}>
            <p className="st-quiet">Nothing to show.</p>
          </Panel>
        ) : (
          <Panel title={row.name} meta={`${count(row.jobs)} ${row.jobs === 1 ? 'job' : 'jobs'} in this period`}>
            <div className="st-big">
              <strong>{chosen === 'lost' ? amount(row.gone) : euro(row.value)}</strong>
              <span className="st-change">
                {chosen === 'lost'
                  ? `${percent((row.gone / (row.used || 1)) * 100)} of what was used, in ${badJobs.length} ${badJobs.length === 1 ? 'job' : 'jobs'}`
                  : `${amount(row.used)} used`}
              </span>
            </div>
            {chosen === 'lost' ? (
              <>
                {(['machine', 'outcome'] as const).map((by) => (
                  <Part key={by} title={by === 'machine' ? 'On which machines' : 'How the job ended'}>
                    <Bars
                      rows={split(jobsOnly(data, badJobs), dimension(by), cost)
                        .map((item) => ({
                          key: item.key,
                          name: item.name,
                          value: sum(bad.filter((use) => item.data.jobs.includes(use.job)).map((use) => use.lost)),
                        }))
                        .sort((a, b) => b.value - a.value)
                        .map((item) => ({ ...item, text: amount(item.value) }))}
                    />
                  </Part>
                ))}
              </>
            ) : (
              <>
                <Part title={`Used per ${step}`}>
                  <Columns
                    label={`${row.name} used`}
                    labels={buckets.map((item) => item.label)}
                    titles={buckets.map((item) => item.title)}
                    series={[
                      {
                        name: 'Used',
                        values: buckets.map((item) =>
                          sum(
                            row.own
                              .filter((use) => use.day >= item.from && use.day <= item.to)
                              .map((use) => use.amount),
                          ),
                        ),
                      },
                    ]}
                    format={amount}
                    closed={buckets.map((item) => item.closed)}
                    height={140}
                  />
                </Part>
                <Part title="Which articles">
                  <Bars
                    limit={5}
                    rows={data.articles
                      .filter((item) => item.type === row.id)
                      .map((item) => ({
                        key: item.id,
                        name: item.name,
                        value: sum(row.own.filter((use) => use.article === item.id).map((use) => use.amount)),
                      }))
                      .filter((item) => item.value)
                      .sort((a, b) => b.value - a.value)
                      .map((item) => ({ ...item, text: amount(item.value) }))}
                  />
                </Part>
              </>
            )}
            <JobsLink
              count={chosen === 'lost' ? failedJobs.length : row.jobs}
              what={chosen !== 'lost' ? undefined : failedJobs.length === 1 ? 'failed job' : 'failed jobs'}
              outcome={chosen === 'lost' ? ['failed', 'partial_failure'] : undefined}
              material={row.id}
            />
          </Panel>
        ))
      }
    />
  );
}
