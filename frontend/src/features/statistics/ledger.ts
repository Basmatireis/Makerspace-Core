// What came in and what was spent, and which article or machine it belongs to.
import { sum, type DateRange, type Filter } from './compute';
import type { Dataset, Job, Purchase, Sale, Use } from './data';

export type Ledger = { data: Dataset; jobs: Job[]; uses: Use[]; sales: Sale[]; purchases: Purchase[] };
export const filtered = (filter: Filter) => Object.values(filter).some((ids) => ids.length > 0);
const narrow = (filter: Filter) => ['machine', 'process', 'group'].some((key) => filter[key]?.length);
const usesOf = (jobs: Job[], filter: Filter = {}) =>
  jobs.flatMap((job) => job.uses).filter((use) => !filter.material?.length || filter.material.includes(use.type));
/** Jobs follow every filter. Sales and purchases know no machine and no pricing group, so they only follow the material. */
export function ledgerOf(data: Dataset, range: DateRange, jobs: Job[], filter: Filter): Ledger {
  const inside = (row: { day: string; article: string | null }) =>
    row.day >= range.from &&
    row.day <= range.to &&
    (!filter.material?.length || filter.material.includes(data.article(row.article ?? '')?.type ?? ''));
  return {
    data,
    jobs,
    uses: usesOf(jobs, filter),
    sales: narrow(filter) ? [] : data.sales.filter(inside),
    purchases: narrow(filter) ? [] : data.purchases.filter(inside),
  };
}
export function between(ledger: Ledger, from: string, to: string): Ledger {
  const inside = (row: { day: string }) => row.day >= from && row.day <= to;
  return {
    data: ledger.data,
    jobs: ledger.jobs.filter(inside),
    uses: ledger.uses.filter(inside),
    sales: ledger.sales.filter(inside),
    purchases: ledger.purchases.filter(inside),
  };
}
const charged = (rows: { charged: number }[]) => sum(rows.map((row) => row.charged));
export const incomeOf = ({ jobs, sales }: Ledger) => charged(jobs) + charged(sales);
export const spentOf = ({ purchases }: Ledger) => sum(purchases.map((item) => item.amount));
export function sourcesOf({ jobs, sales }: Ledger) {
  const time = sum(jobs.map((job) => job.time));
  return [
    { name: 'Machine time', value: time },
    { name: 'Material in jobs', value: charged(jobs) - time },
    { name: 'Articles sold directly', value: charged(sales.filter((sale) => sale.article)) },
    { name: 'Other items on orders', value: charged(sales.filter((sale) => !sale.article)) },
  ].filter((item) => Math.abs(item.value) >= 0.005);
}
/** What the material itself brought in, in jobs and sold directly. */
export const materialIncome = ({ uses, sales }: Ledger) => sum(uses.map((use) => use.charge)) + charged(sales);

export type Node = {
  id: string;
  /** Categories and variants open to what is in them. */
  parents: string[];
  name: string;
  path: string;
  unit: string;
  own: Ledger;
  income: number;
  cost: number;
  bought: number;
  amount: number;
  children: Node[];
};
/** Category, variant, article, each with what it brought in, what it cost and what was bought. Articles without a variant stand directly in their category. */
export function articleTree(ledger: Ledger): Node[] {
  const { data } = ledger;
  const group = <T extends { article: string | null }>(rows: T[]) => {
    const all = new Map<string, T[]>();
    for (const row of rows) {
      if (!row.article) continue;
      const list = all.get(row.article);
      if (list) list.push(row);
      else all.set(row.article, [row]);
    }
    return all;
  };
  const uses = group(ledger.uses);
  const sales = group(ledger.sales);
  const purchases = group(ledger.purchases);
  const node = (
    id: string,
    type: string,
    name: string,
    path: string,
    parents: string[],
    articles: string[],
    children: Node[],
  ): Node => {
    const of = <T>(rows: Map<string, T[]>) => articles.flatMap((article) => rows.get(article) ?? []);
    const own: Ledger = { data, jobs: [], uses: of(uses), sales: of(sales), purchases: of(purchases) };
    own.jobs = [...new Set(own.uses.map((use) => use.job))];
    return {
      id,
      parents,
      name,
      path,
      unit: data.unitOf(type),
      own,
      children,
      income: materialIncome(own),
      cost: sum(own.uses.map((use) => use.cost)) + sum(own.sales.map((sale) => sale.cost)),
      bought: spentOf(own),
      amount: sum(own.uses.map((use) => use.amount)) + sum(own.sales.map((sale) => sale.amount)),
    };
  };
  const most = (rows: Node[]) => rows.filter((row) => row.amount || row.bought).sort((a, b) => b.income - a.income);
  return most(
    data.types.map((type) => {
      const all = data.articles.filter((item) => item.type === type.id);
      const leaf = (item: (typeof all)[0], parents: string[]) =>
        node(
          item.id,
          type.id,
          item.name,
          item.variant ? `${type.name}, ${item.variant}` : type.name,
          parents,
          [item.id],
          [],
        );
      const variants = [...new Set(all.map((item) => item.variant))].filter((variant) => variant !== null);
      const children = most([
        ...variants.map((variant) => {
          const own = all.filter((item) => item.variant === variant);
          const id = `${type.id}/${variant}`;
          return node(
            id,
            type.id,
            variant,
            type.name,
            [type.id],
            own.map((item) => item.id),
            most(own.map((item) => leaf(item, [type.id, id]))),
          );
        }),
        ...all.filter((item) => item.variant === null).map((item) => leaf(item, [type.id])),
      ]);
      const path = `${all.length} ${all.length === 1 ? 'article' : 'articles'}`;
      return node(
        type.id,
        type.id,
        type.name,
        path,
        [],
        all.map((item) => item.id),
        children,
      );
    }),
  );
}
/** What the money was spent on: the stock by category, the rest by working group. */
export function spentOn({ data, purchases }: Ledger) {
  const parts = new Map<string, { id: string; name: string; kind: Purchase['kind']; rows: Purchase[] }>();
  for (const row of purchases) {
    const type = row.article && data.article(row.article)?.type;
    const name = type ? (data.type(type)?.name ?? 'Other stock') : row.kind === 'Stock' ? 'Other stock' : row.from;
    const id = `${row.kind}/${name}`;
    const part = parts.get(id) ?? { id, name, kind: row.kind, rows: [] };
    parts.set(id, part);
    part.rows.push(row);
  }
  return [...parts.values()]
    .map((part) => ({ ...part, value: sum(part.rows.map((row) => row.amount)) }))
    .sort((a, b) => b.value - a.value);
}
