// PROTOTYPE: what came in and what was spent, and which article or machine it belongs to.
import { ARTICLES, MATERIALS, PART_TYPES, PURCHASES, SALES, type Job, type Purchase, type Sale } from './data';
import { sum, type DateRange, type Filter } from './compute';

export type Ledger = { jobs: Job[]; sales: Sale[]; purchases: Purchase[] };
const typeOf = new Map(ARTICLES.map((item) => [item.id, item.type]));
export const filtered = (filter: Filter) => Object.values(filter).some((ids) => ids.length > 0);
const narrow = (filter: Filter) => ['machine', 'process', 'group'].some((key) => filter[key]?.length);
/** Jobs follow every filter. Sales and purchases know no machine and no pricing group, so they only follow the material. */
export function ledgerOf(range: DateRange, jobs: Job[], filter: Filter): Ledger {
  const inside = (row: { day: string; article?: string }) => row.day >= range.from && row.day <= range.to && (!filter.material?.length || (row.article !== undefined && filter.material.includes(typeOf.get(row.article)!)));
  return { jobs, sales: narrow(filter) ? [] : SALES.filter(inside), purchases: narrow(filter) ? [] : PURCHASES.filter(inside) };
}
export const between = (ledger: Ledger, from: string, to: string): Ledger => { const inside = (row: { day: string }) => row.day >= from && row.day <= to; return { jobs: ledger.jobs.filter(inside), sales: ledger.sales.filter(inside), purchases: ledger.purchases.filter(inside) }; };
export const incomeOf = ({ jobs, sales }: Ledger) => sum(jobs.map((job) => job.charged)) + sum(sales.map((sale) => sale.charged));
export const spentOf = ({ purchases }: Ledger) => sum(purchases.map((item) => item.amount));
export const sourcesOf = ({ jobs, sales }: Ledger) => [
  { name: 'Machine time', value: sum(jobs.map((job) => job.time)) }, { name: 'Material in jobs', value: sum(jobs.map((job) => job.charged - job.time)) }, { name: 'Articles sold directly', value: sum(sales.map((sale) => sale.charged)) },
];

export const typeName = (type: string) => MATERIALS.find((item) => item.id === type)?.name ?? PART_TYPES.find((item) => item.id === type)?.name ?? type;
export type Node = { id: string; parent?: string; level: 0 | 1 | 2; name: string; path: string; unit: string; own: Ledger; income: number; cost: number; bought: number; amount: number; children: Node[] };
/** Type, variant, article, each with what it brought in, what it cost and what was bought. */
export function articleTree(ledger: Ledger): Node[] {
  const node = (id: string, level: 0 | 1 | 2, name: string, path: string, articles: string[], children: Node[], parent?: string): Node => {
    const has = new Set(articles); const own = { jobs: ledger.jobs.filter((job) => has.has(job.article)), sales: ledger.sales.filter((sale) => has.has(sale.article)), purchases: ledger.purchases.filter((item) => item.article && has.has(item.article)) };
    return { id, parent, level, name, path, unit: MATERIALS.find((item) => item.id === id.split('/')[0])?.unit ?? 'pcs', own, children,
      income: sum(own.jobs.map((job) => job.charged - job.time)) + sum(own.sales.map((sale) => sale.charged)), cost: sum(own.jobs.map((job) => job.cost)) + sum(own.sales.map((sale) => sale.cost)), bought: spentOf(own), amount: sum(own.jobs.map((job) => job.amount)) + sum(own.sales.map((sale) => sale.amount)) };
  };
  const most = (rows: Node[]) => rows.filter((row) => row.amount || row.bought).sort((a, b) => b.income - a.income);
  return most([...new Set(ARTICLES.map((item) => item.type))].map((type) => {
    const all = ARTICLES.filter((item) => item.type === type);
    const variants = most([...new Set(all.map((item) => item.variant))].map((variant) => {
      const own = all.filter((item) => item.variant === variant);
      return node(`${type}/${variant}`, 1, variant, typeName(type), own.map((item) => item.id), most(own.map((item) => node(item.id, 2, item.name, `${typeName(type)}, ${variant}`, [item.id], [], `${type}/${variant}`))), type);
    }));
    return node(type, 0, typeName(type), `${variants.length} ${variants.length === 1 ? 'variant' : 'variants'}`, all.map((item) => item.id), variants);
  }));
}
/** What the money was spent on: the stock by type, the rest by working group. */
export function spentOn(purchases: Purchase[]) {
  const parts = new Map<string, { id: string; name: string; kind: string; rows: Purchase[] }>();
  for (const row of purchases) { const name = row.article ? typeName(typeOf.get(row.article)!) : row.from; const id = `${row.kind}/${name}`; if (!parts.has(id)) parts.set(id, { id, name, kind: row.kind, rows: [] }); parts.get(id)!.rows.push(row); }
  return [...parts.values()].map((part) => ({ ...part, value: sum(part.rows.map((row) => row.amount)) })).sort((a, b) => b.value - a.value);
}
