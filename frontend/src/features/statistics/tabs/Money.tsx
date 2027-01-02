import { useMemo, useState } from 'react';
import { Button } from '@carbon/react';
import { ChevronDown, ChevronRight } from '@carbon/icons-react';
import { addDays, dayMonthLabel } from '../period';
import { NO_GROUP } from '../data';
import {
  amountText,
  bucketsOf,
  count,
  decimal,
  dimension,
  euro,
  hoursText,
  measure,
  percent,
  split,
  stepOf,
  sum,
  jobsText,
} from '../compute';
import { Bars, Columns, Legend } from '../charts';
import { Board, Picture, type TabProps } from '../Board';
import { Blocks, Keys, placeOf, Points, timeAxis } from '../forms';
import { Flow } from '../Flow';
import {
  articleTree,
  between,
  filtered,
  incomeOf,
  ledgerOf,
  materialIncome,
  sourcesOf,
  spentOf,
  spentOn,
  type Node,
} from '../ledger';
import { Change, Panel, Part, useNarrow } from '../parts';
import { useStats } from '../store';
import { useMode, useSay } from '../report/mode';
import { JobsLink } from '../JobsLink';

const AGES = [
  ['Under 2 weeks', 0, 14],
  ['2 to 8 weeks', 14, 56],
  ['Over 8 weeks', 56, 9999],
] as const;
const signed = (value: number) => `${value > 0 ? '+' : ''}${euro(value)}`;
export function Money({ figure, pick }: TabProps) {
  const { data, now, then, shift, range, filter, periodName } = useStats();
  const [chosen, setChosen] = useState(figure ?? 'flow');
  const [picked, setPicked] = useState<string | undefined>(pick);
  const narrow = useNarrow();
  const say = useSay();
  const mode = useMode();
  const [opened, setOpened] = useState<string[]>([]);
  const ledger = useMemo(() => ledgerOf(data, range, now.jobs, filter), [data, range, now, filter]);
  const old = useMemo(
    () =>
      then
        ? ledgerOf(data, { from: addDays(range.from, -shift), to: addDays(range.to, -shift) }, then.jobs, filter)
        : null,
    [data, then, range, shift, filter],
  );
  const tree = useMemo(() => articleTree(ledger), [ledger]);
  const { jobs } = now;
  const step = stepOf(range);
  const buckets = bucketsOf(range, step, data);
  const charged = measure('charged');
  const cost = measure('cost');
  const perHour = measure('perhour');
  const income = incomeOf(ledger);
  const spent = spentOf(ledger);
  const spending = spentOn(ledger);
  const age = (day: string) => (Date.parse(data.today) - Date.parse(day)) / 86_400_000;
  const total = (rows: typeof jobs) => sum(rows.map((job) => job.charged));
  const open = [
    ['Not on an order', jobs.filter((job) => job.billing === 'unordered')],
    ['Ordered, not paid', jobs.filter((job) => job.billing === 'awaiting_payment')],
  ] as const;
  const openAll = open.flatMap(([, rows]) => rows);
  const machines = split(now, dimension('machine'), charged);
  const groups = split(now, dimension('group'), charged);
  const firstGroup = [...groups].sort((a, b) => b.value - a.value)[0];
  const figures = [
    {
      id: 'flow',
      group: 'Overall',
      label: 'Income and expenses',
      value: signed(income - spent),
      change: (
        <span className="st-change">
          {euro(income)} in, {euro(spent)} out
        </span>
      ),
    },
    {
      id: 'spent',
      group: 'Overall',
      label: 'What it was spent on',
      value: euro(spent),
      change: <Change by={cost} now={spent} then={old && spentOf(old)} suffix={false} />,
    },
    {
      id: 'open',
      group: 'Overall',
      label: 'Not paid yet',
      value: euro(total(openAll)),
      change: <span className="st-change">{jobsText(openAll.length)}</span>,
    },
    {
      id: 'articles',
      group: 'What brought in how much',
      label: 'Articles and variants',
      value: euro(sum(tree.map((item) => item.income))),
      change: <span className="st-change">{tree[0] ? `most: ${tree[0].name}` : ' '}</span>,
    },
    {
      id: 'machines',
      group: 'What brought in how much',
      label: 'Machines',
      value: euro(charged.value(now)),
      change: <span className="st-change">{machines[0] ? `most: ${machines[0].name}` : ' '}</span>,
    },
    {
      id: 'groups',
      group: 'What brought in how much',
      label: 'Pricing groups',
      value: firstGroup ? percent((firstGroup.value / (charged.value(now) || 1)) * 100) : '–',
      change: (
        <span className="st-change">
          {firstGroup ? (firstGroup.key === NO_GROUP ? 'without a pricing group' : `from ${firstGroup.name}`) : ' '}
        </span>
      ),
    },
  ];
  const choose = (id: string) => {
    setChosen(id);
    setPicked(undefined);
  };
  const scope = filtered(filter)
    ? ' Purchases and articles sold directly have no machine and no pricing group, so they only follow the filter for material.'
    : '';
  let picture;
  let panel;
  if (chosen === 'flow') {
    const rows = buckets.map((item) => {
      const own = between(ledger, item.from, item.to);
      return { ...item, own, income: incomeOf(own), spent: spentOf(own) };
    });
    const bucket = rows.find((item) => item.key === picked);
    const own = bucket?.own ?? ledger;
    const inn = incomeOf(own);
    const out = spentOf(own);
    picture = (
      <Picture
        title={`Income and expenses per ${step}`}
        note={`Income: jobs and articles sold, by the day they were made. Expenses: purchases by the day they were bought.${scope}`}
        legend={<Legend items={['Income', 'Expenses']} />}
        data={{
          head: ['Period', 'Income €', 'Expenses €', 'Result €'],
          rows: rows.map((item) => [item.title, item.income, item.spent, item.income - item.spent]),
        }}
        format={euro}
      >
        <Flow rows={rows} selected={bucket?.key} onSelect={(key) => setPicked(key === picked ? undefined : key)} />
      </Picture>
    );
    panel = (
      <Panel title={bucket ? bucket.title : periodName}>
        <div className="st-big">
          <strong>{signed(inn - out)}</strong>
          {bucket || !old ? (
            <span className="st-change">
              {euro(inn)} in, {euro(out)} out
            </span>
          ) : (
            <Change by={charged} now={inn - out} then={incomeOf(old) - spentOf(old)} />
          )}
        </div>
        <Part title={`Income ${euro(inn)}`}>
          <Bars
            rows={sourcesOf(own).map((item) => ({
              key: item.name,
              name: item.name,
              value: item.value,
              text: euro(item.value),
            }))}
          />
        </Part>
        <Part title={`Expenses ${euro(out)}`}>
          {out ? (
            <Bars
              limit={4}
              rows={spentOn(own).map((item) => ({
                key: item.id,
                name: item.name,
                value: item.value,
                text: euro(item.value),
              }))}
            />
          ) : (
            <p className="st-quiet">Nothing was bought.</p>
          )}
        </Part>
      </Panel>
    );
  } else if (chosen === 'spent') {
    const row = spending.find((item) => item.id === picked) ?? spending[0];
    const before = old && spentOn(old);
    picture = (
      <Picture
        title="What the money was spent on"
        legend={<Legend items={['Stock', 'Working groups']} />}
        note={`Stock bought for the inventory, and purchases of the working groups.${scope}`}
        data={{
          head: ['Day', 'Kind', 'For', 'What', 'From', '€'],
          rows: spending.flatMap((item) =>
            item.rows.map((buy) => [buy.day, buy.kind, item.name, buy.what, buy.article ? buy.from : '', buy.amount]),
          ),
        }}
        format={euro}
      >
        <Blocks
          label="Expenses"
          selected={row?.id}
          onSelect={setPicked}
          blocks={spending.map((item) => ({
            id: item.id,
            name: item.name,
            value: item.value,
            text: euro(item.value),
            note: `${percent((item.value / spent) * 100)} of all expenses`,
            color: item.kind === 'Stock' ? 'var(--st-1)' : 'var(--st-2)',
            change: (
              <Change
                by={cost}
                now={item.value}
                then={before ? (before.find((entry) => entry.id === item.id)?.value ?? 0) : null}
                suffix={false}
              />
            ),
          }))}
        />
      </Picture>
    );
    panel = row ? (
      <Panel title={row.name} meta={row.kind === 'Stock' ? 'Bought for the stock' : 'Purchases of this working group'}>
        <div className="st-big">
          <strong>{euro(row.value)}</strong>
          <span className="st-change">{percent((row.value / spent) * 100)} of all expenses</span>
        </div>
        <Part title="Latest purchases">
          <ul className="st-lined">
            {[...row.rows]
              .reverse()
              .slice(0, 7)
              .map((buy, index) => (
                <li key={index} className="st-pair">
                  <strong>{buy.what}</strong>
                  <span>{euro(buy.amount)}</span>
                  <small>
                    {dayMonthLabel(buy.day)} {buy.day.slice(0, 4)}
                    {buy.article ? `, ${buy.from}` : ''}
                  </small>
                </li>
              ))}
          </ul>
        </Part>
      </Panel>
    ) : (
      <Panel title="Expenses">
        <p className="st-quiet">Nothing was bought in this period.</p>
      </Panel>
    );
  } else if (chosen === 'articles') {
    const all = tree.flatMap((type) => [type, ...type.children.flatMap((variant) => [variant, ...variant.children])]);
    const row = all.find((item) => item.id === picked) ?? tree[0];
    const shown = all.filter((item) => item.parents.every((id) => opened.includes(id)));
    const top = Math.max(1, ...tree.map((item) => item.income));
    const press = (item: Node) => {
      const on = item.id === row?.id;
      setPicked(item.id);
      if (item.children.length && (on || !opened.includes(item.id)))
        setOpened(opened.includes(item.id) ? opened.filter((id) => id !== item.id) : [...opened, item.id]);
    };
    const buys = row ? [...row.own.purchases].reverse() : [];
    const sold = row ? sum(row.own.sales.map((sale) => sale.charged)) : 0;
    picture = (
      <Picture
        title="Income per article and variant"
        legend={
          <Keys
            items={[
              ['box', 'Left after the cost'],
              ['idle', 'Cost of the material', 'var(--st-other)'],
            ]}
          />
        }
        note={`The material in jobs and what was sold directly, without machine time. Cost is the purchase price of what was used.${scope}`}
        data={{
          head: ['Article', 'In', 'Income €', 'Cost €', 'Left €', 'Bought €'],
          rows: all.map((item) => [
            item.name,
            item.parents.length ? item.path : '',
            item.income,
            item.cost,
            item.income - item.cost,
            item.bought,
          ]),
        }}
        format={euro}
      >
        <div className="st-tree">
          <div className="st-tree__head">
            <span>{say('Article')}</span>
            <span />
            <span>{say('Income')}</span>
            <span>{say('Cost')}</span>
            <span>{say('Left')}</span>
          </div>
          {shown.slice(0, mode?.limit).map((item) => (
            <button
              type="button"
              key={item.id}
              className={`is-${item.parents.length}`}
              aria-pressed={item.id === row?.id}
              aria-expanded={item.children.length ? opened.includes(item.id) : undefined}
              onClick={() => press(item)}
            >
              <span>
                {item.children.length ? (
                  opened.includes(item.id) ? (
                    <ChevronDown />
                  ) : (
                    <ChevronRight />
                  )
                ) : (
                  <svg width={16} height={16} aria-hidden="true" />
                )}
                {say(item.name)}
              </span>
              <i>
                <b style={{ inlineSize: `${(Math.max(0, item.income - item.cost) / top) * 100}%` }} />
                <b className="is-cost" style={{ inlineSize: `${(Math.min(item.income, item.cost) / top) * 100}%` }} />
              </i>
              <span>{say(euro(item.income))}</span>
              <span>{say(euro(item.cost))}</span>
              <span>{say(euro(item.income - item.cost))}</span>
            </button>
          ))}
        </div>
      </Picture>
    );
    panel = row ? (
      <Panel title={row.name} meta={row.path}>
        <div className="st-big">
          <strong>{euro(row.income)}</strong>
          <span className="st-change">{euro(row.income - row.cost)} left after its cost</span>
        </div>
        <Part title={`Income per ${step}`}>
          <Columns
            label={`Income from ${row.name}`}
            labels={buckets.map((item) => item.label)}
            titles={buckets.map((item) => item.title)}
            series={[
              {
                name: 'Income',
                values: buckets.map((item) => {
                  const own = between(row.own, item.from, item.to);
                  return materialIncome(own);
                }),
              },
            ]}
            format={euro}
            closed={buckets.map((item) => item.closed)}
            height={140}
          />
        </Part>
        <dl className="st-facts">
          <dt>In jobs</dt>
          <dd>{euro(row.income - sold)}</dd>
          <dt>Sold directly</dt>
          <dd>{euro(sold)}</dd>
          <dt>Used and sold</dt>
          <dd>{amountText(row.amount, row.unit)}</dd>
          <dt>Bought in this period</dt>
          <dd>{euro(row.bought)}</dd>
          {buys[0] && (
            <>
              <dt>Last purchase</dt>
              <dd>
                {dayMonthLabel(buys[0].day)}, {euro(buys[0].amount)}
              </dd>
            </>
          )}
        </dl>
        <JobsLink count={row.own.jobs.length} articles={[...new Set(row.own.uses.map((use) => use.article))]} />
      </Panel>
    ) : (
      <Panel title="Articles">{null}</Panel>
    );
  } else if (chosen === 'machines') {
    const row = machines.find((item) => item.key === picked) ?? machines[0];
    const before = then && split(then, dimension('machine'), charged);
    const time = (part: typeof now) => sum(part.jobs.map((job) => job.time));
    picture = (
      <Picture
        title="Income per machine"
        note={charged.hint}
        legend={<Legend items={['Machine time', 'Material']} />}
        data={{
          head: [
            'Machine',
            'Income €',
            'Machine time €',
            'Material €',
            'Hours',
            '€ per hour',
            'Material cost €',
            'Left €',
          ],
          rows: machines.map((item) => [
            item.name,
            item.value,
            time(item.data),
            item.value - time(item.data),
            measure('hours').value(item.data),
            perHour.value(item.data),
            cost.value(item.data),
            item.value - cost.value(item.data),
          ]),
        }}
        format={decimal}
      >
        <Blocks
          label="Income per machine"
          selected={row?.key}
          onSelect={setPicked}
          blocks={machines.map((item) => ({
            id: item.key,
            name: item.name,
            value: item.value,
            text: euro(item.value),
            note: `${euro(perHour.value(item.data))} per hour`,
            parts: [time(item.data), item.value - time(item.data)],
            change: (
              <Change
                by={charged}
                now={item.value}
                then={before ? (before.find((entry) => entry.key === item.key)?.value ?? 0) : null}
                suffix={false}
              />
            ),
          }))}
        />
      </Picture>
    );
    panel = row ? (
      <Panel
        title={row.name}
        meta={`${percent((row.value / (charged.value(now) || 1)) * 100)} of the income from jobs`}
      >
        <div className="st-big">
          <strong>{euro(row.value)}</strong>
          <span className="st-change">{euro(row.value - cost.value(row.data))} left after material</span>
        </div>
        <dl className="st-facts">
          <dt>Per machine hour</dt>
          <dd>{euro(perHour.value(row.data))}</dd>
          <dt>Per job</dt>
          <dd>{euro(measure('average').value(row.data))}</dd>
          <dt>Running time</dt>
          <dd>{hoursText(measure('hours').value(row.data))}</dd>
          <dt>Material cost</dt>
          <dd>{euro(cost.value(row.data))}</dd>
        </dl>
        <Part title="Who it comes from">
          <Bars
            rows={split(row.data, dimension('group'), charged).map((item) => ({
              key: item.key,
              name: item.name,
              value: item.value,
              text: euro(item.value),
            }))}
          />
        </Part>
        <JobsLink count={row.data.jobs.length} machine={row.key} />
      </Panel>
    ) : (
      <Panel title="Machines">{null}</Panel>
    );
  } else if (chosen === 'groups') {
    const row = groups.find((item) => item.key === picked) ?? firstGroup;
    const before = then && split(then, dimension('group'), charged);
    const list = (part: typeof now) => sum(part.jobs.map((job) => job.list));
    picture = (
      <Picture
        title="Income per pricing group"
        note={charged.hint}
        data={{
          head: ['Pricing group', 'Income €', 'Discounts €', 'Material cost €', 'Left €'],
          rows: groups.map((item) => [
            item.name,
            item.value,
            list(item.data) - item.value,
            cost.value(item.data),
            item.value - cost.value(item.data),
          ]),
        }}
        format={euro}
      >
        <Blocks
          label="Income per pricing group"
          selected={row?.key}
          onSelect={setPicked}
          blocks={groups.map((item) => ({
            id: item.key,
            name: item.name,
            value: item.value,
            text: euro(item.value),
            note: `${percent((item.value / (charged.value(now) || 1)) * 100)}, ${jobsText(item.data.jobs.length)}`,
            change: (
              <Change
                by={charged}
                now={item.value}
                then={before ? (before.find((entry) => entry.key === item.key)?.value ?? 0) : null}
                suffix={false}
              />
            ),
          }))}
        />
      </Picture>
    );
    panel = row ? (
      <Panel
        title={row.name}
        meta={`${percent((row.value / (charged.value(now) || 1)) * 100)} of the income from jobs`}
      >
        <div className="st-big">
          <strong>{euro(row.value)}</strong>
          <span className="st-change">{euro(row.value - cost.value(row.data))} left after material</span>
        </div>
        <dl className="st-facts">
          <dt>Per job</dt>
          <dd>{euro(measure('average').value(row.data))}</dd>
          <dt>Discounts given</dt>
          <dd>{euro(Math.max(0, list(row.data) - row.value))}</dd>
        </dl>
        <Part title="On which machines">
          <Bars
            limit={5}
            rows={split(row.data, dimension('machine'), charged).map((item) => ({
              key: item.key,
              name: item.name,
              value: item.value,
              text: euro(item.value),
            }))}
          />
        </Part>
        {row.key !== NO_GROUP && (
          <Button kind="tertiary" size="md" onClick={() => narrow('group', row.key)}>
            {filter.group?.includes(row.key) ? 'Remove this filter' : `Show only ${row.name}`}
          </Button>
        )}
      </Panel>
    ) : (
      <Panel title="Pricing groups">{null}</Panel>
    );
  } else {
    const all = { from: range.from, to: range.to };
    const job = openAll.find((item) => item.id === picked);
    const stateOf = (item: (typeof jobs)[0]) =>
      item.billing === 'awaiting_payment' ? 'Ordered, not paid' : 'Not on an order';
    const days = (item: (typeof jobs)[0]) => `${count(age(item.day))} days old`;
    const zones = [...AGES]
      .reverse()
      .map(([name, from, to]) => {
        const own = openAll.filter((item) => age(item.day) >= from && age(item.day) < to);
        return {
          name,
          note: own.length ? `${euro(total(own))}, ${count(own.length)} ${own.length === 1 ? 'job' : 'jobs'}` : 'None',
          from: Math.max(0, placeOf(all, addDays(data.today, 1 - to))),
          to: Math.min(1, placeOf(all, addDays(data.today, -from), 24)),
        };
      })
      .filter((zone) => zone.to > zone.from);
    const oldest = [...openAll].sort((a, b) => a.day.localeCompare(b.day)).slice(0, 4);
    const machine = (id: string) => dimension('machine').name(id, data);
    picture = (
      <Picture
        title="Finished jobs that are not paid"
        note="Further left is older, further up is more money."
        legend={<Legend items={open.map(([name]) => name)} />}
        data={{
          head: ['Job', 'Day', 'Days old', 'Machine', 'State', '€'],
          rows: [...openAll]
            .sort((a, b) => a.day.localeCompare(b.day))
            .map((item) => [item.id, item.day, age(item.day), machine(item.machine), stateOf(item), item.charged]),
        }}
        format={(value, column) => (column === 2 ? count(value) : euro(value))}
      >
        {openAll.length ? (
          <Points
            label="Jobs that are not paid, by day and price"
            selected={job && job.id}
            onSelect={(id) => setPicked(id === picked ? undefined : id)}
            axis={timeAxis(all)}
            zones={zones}
            format={euro}
            points={openAll.map((item) => ({
              id: item.id,
              at: placeOf(all, item.day, item.start),
              value: item.charged,
              color: item.billing === 'awaiting_payment' ? 'var(--st-2)' : 'var(--st-1)',
              title: `${dayMonthLabel(item.day)} ${item.day.slice(0, 4)}, ${days(item)}`,
              lines: [
                [euro(item.charged), stateOf(item)],
                [machine(item.machine), ''],
              ],
            }))}
          />
        ) : (
          <p className="st-quiet">Everything is paid.</p>
        )}
      </Picture>
    );
    panel = job ? (
      <Panel title={machine(job.machine)} meta={job.id}>
        <div className="st-big">
          <strong>{euro(job.charged)}</strong>
          <span className="st-change">{stateOf(job)}</span>
        </div>
        <dl className="st-facts">
          <dt>Started</dt>
          <dd>
            {dayMonthLabel(job.day)} {job.day.slice(0, 4)}
          </dd>
          <dt>Age</dt>
          <dd>{count(age(job.day))} days</dd>
          <dt>Material</dt>
          <dd>
            {dimension('material')
              .of(job)
              .map((key) => dimension('material').name(key, data))
              .join(', ')}
          </dd>
          <dt>Pricing group</dt>
          <dd>{dimension('group').name(job.group, data)}</dd>
        </dl>
        <div className="st-row">
          <JobsLink count={1} search={job.id} from={job.day} to={job.day} />
          <Button kind="ghost" size="md" onClick={() => setPicked(undefined)}>
            Back to all
          </Button>
        </div>
      </Panel>
    ) : (
      <Panel title="Not paid yet">
        <div className="st-big">
          <strong>{euro(total(openAll))}</strong>
          <span className="st-change">{jobsText(openAll.length)}</span>
        </div>
        {open.map(
          ([name, rows], index) =>
            rows.length > 0 && (
              <Part key={name} title={name}>
                <dl className="st-facts">
                  <dt>
                    {count(rows.length)} {rows.length === 1 ? 'job' : 'jobs'}
                  </dt>
                  <dd>{euro(total(rows))}</dd>
                </dl>
                <JobsLink count={rows.length} billing={index ? 'on_order' : 'not_on_order'} unpaid={index === 1} />
              </Part>
            ),
        )}
        {oldest.length > 0 && (
          <Part title="Oldest">
            <ul className="st-lined">
              {oldest.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => setPicked(item.id)}>
                    {machine(item.machine)}, {euro(item.charged)}
                    <small>
                      {dayMonthLabel(item.day)}, {stateOf(item).toLowerCase()}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          </Part>
        )}
      </Panel>
    );
  }
  return (
    <Board
      tab="money"
      figures={figures}
      chosen={chosen}
      onChoose={choose}
      onPick={setPicked}
      picture={picture}
      panel={panel}
    />
  );
}
