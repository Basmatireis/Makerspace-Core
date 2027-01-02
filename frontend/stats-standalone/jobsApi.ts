// PROTOTYPE: answers the requests of Core's own Jobs page from the sample jobs, so that the links from Statistics lead to the real page.
import { setApiTransport } from '../src/api/http-client';
import { PermissionId } from '../src/api/generated/models';
import { zonedDateTimeToISO } from '../src/app/dateTime';
import { ARTICLES, JOBS, MACHINES, type Job } from './data';
import { typeName } from './ledger';

/** Filters the Jobs page does not have yet: several values, a material, a pricing group, not paid. */
export type Extra = { key: 'machine' | 'process' | 'material' | 'group' | 'article' | 'unpaid'; ids: string[] };
let extras: Extra[] = [];
export const setExtras = (next: Extra[]) => { extras = next; };

const clock = (hour: number) => `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60 + 1e-6)).padStart(2, '0')}`;
const startOf = (job: Job) => zonedDateTimeToISO(job.day, clock(job.start));
export const reference = (job: Job) => `J-${job.day.slice(0, 4)}-${String(job.no).padStart(6, '0')}`;
const FIRST = ['Anna', 'Ben', 'Clara', 'David', 'Ela', 'Felix', 'Greta', 'Hannes', 'Ida', 'Jonas', 'Kira', 'Luca', 'Mira', 'Nils', 'Olga', 'Paul', 'Rosa', 'Simon', 'Tina', 'Vera'];
const LAST = ['Auer', 'Berger', 'Ebner', 'Fuchs', 'Gruber', 'Huber', 'Koller', 'Lang', 'Moser', 'Novak', 'Pichler', 'Reiter', 'Steiner', 'Wagner', 'Winkler', 'Zeller', 'Eder'];
const nameOf = (person: number) => `${FIRST[person % 20]} ${LAST[person % 17]}`;
const WHAT: Record<string, string[]> = { '3D printing': ['Gehäuse', 'Halterung', 'Zahnrad', 'Kabelclip', 'Modell'], 'Laser cutting': ['Schild', 'Box', 'Frontplatte'], 'Vinyl cutting': ['Sticker', 'Shirt-Motiv'], Embroidery: ['Patch', 'Logo'], 'UV printing': ['Schild'], Metalwork: ['Aluteil'] };
const titleOf = (job: Job) => { const names = WHAT[job.process] ?? ['Job']; return names[job.no % names.length]; };
const statusOf = (job: Job) => job.outcome.toLowerCase();
const billingOf = (job: Job) => (job.charged <= 0 ? { state: 'nothing_to_bill' } : job.billed ? { state: 'on_order', orderId: `order-${job.no}`, orderReference: `O-${job.day.slice(0, 4)}-${String(job.no).padStart(6, '0')}` } : { state: 'not_on_order' });
const customerOf = (job: Job) => ({ kind: 'person', id: `person-${job.person}`, displayName: nameOf(job.person), pricingGroup: { id: job.group, name: job.group }, pricingGroupAssignmentVersion: 1 });
const operatorOf = (job: Job) => ({ personId: `staff-${job.no % 7}`, displayName: nameOf(301 + (job.no % 7)) });
const machineOf = (id: string) => { const machine = MACHINES.find((item) => item.id === id)!; return { id, name: machine.name, process: { id: machine.process, name: machine.process, active: true, integration: 'none', measures: [], version: 1 }, status: 'active', condition: 'working', automaticCollectionEnabled: machine.printer, jobCount: 0, runtimeSeconds: 0, failureRate: '0', attention: [], version: 1 }; };
const itemOf = (job: Job) => ({ kind: 'job', id: `job-${job.no}`, displayId: reference(job), title: titleOf(job), runCount: 1, machineId: job.machine, machineName: machineOf(job.machine).name, customer: customerOf(job), operator: operatorOf(job), status: statusOf(job), source: 'manual', startedAt: startOf(job), endsAt: new Date(Date.parse(startOf(job)) + job.hours * 3_600_000).toISOString(), effectivePrice: job.charged.toFixed(2), billing: billingOf(job), attention: [], version: 1 });
function detailOf(job: Job) {
  const item = itemOf(job); const article = ARTICLES.find((entry) => entry.id === job.article); const seconds = Math.round(job.hours * 3600);
  const usages = article ? [{ id: 'usage', ownership: 'makerspace', materialName: `${article.variant} ${article.name}`, materialTypeName: typeName(article.type), unit: ({ plywood: 'piece', acrylic: 'piece', vinyl: 'meter', yarn: 'meter' } as Record<string, string>)[article.type] ?? 'gram', quantity: job.amount.toFixed(1), quantityBasis: 'actual', staffCorrected: false }] : [];
  const run = { id: `run-${job.no}`, displayId: reference(job).replace('J', 'R'), machineId: job.machine, machineName: item.machineName, source: 'manual', state: 'active', startedAt: item.startedAt, endedAt: item.endsAt, durationSeconds: seconds, outcome: item.status, outcomeFromMachine: false, usages, measures: {}, usagesFromMachine: false, reportedUsageItems: [], materialChangedDuringRun: false, hiddenFromSignage: false, jobHiddenFromSignage: false, silent: false, version: 1 };
  return { ...item, machine: machineOf(job.machine), runs: [run], endedAt: item.endsAt, durationSeconds: seconds, measures: {}, outcome: item.status, outcomeOverridden: false, notes: job.reason || null, pricingStatus: 'complete', calculatedPrice: job.list.toFixed(2), nothingToBill: job.charged <= 0, hiddenFromSignage: false, createdAt: item.startedAt, updatedAt: item.startedAt };
}
const OF: Record<Extra['key'], (job: Job, ids: string[]) => boolean> = {
  machine: (job, ids) => ids.includes(job.machine), process: (job, ids) => ids.includes(job.process), material: (job, ids) => ids.includes(job.material), group: (job, ids) => ids.includes(job.group),
  article: (job, ids) => ids.some((id) => job.article === id || job.article.startsWith(`${id}/`)), unpaid: (job) => !job.paid,
};
function list(query: URLSearchParams) {
  const all = (key: string) => query.getAll(key); const one = (key: string) => query.get(key) ?? ''; const has = (key: string, value: string) => !all(key).length || all(key).includes(value);
  const words = one('search').toLowerCase(); const from = one('from') ? Date.parse(one('from')) : -Infinity; const to = one('to') ? Date.parse(one('to')) : Infinity;
  // Cheap tests first: the day tells enough about most jobs.
  const found = JOBS.filter((job) => has('status', statusOf(job)) && has('machineId', job.machine) && has('billing', billingOf(job).state) && (!one('customerId') || one('customerId') === `person-${job.person}`) && (!one('operatorPersonId') || one('operatorPersonId') === operatorOf(job).personId) && !one('attention')
    && extras.every((extra) => OF[extra.key](job, extra.ids)) && (() => { const start = Date.parse(startOf(job)); return start >= from && start < to; })()
    && (!words || `${reference(job)} ${titleOf(job)} ${machineOf(job.machine).name} ${nameOf(job.person)} ${operatorOf(job).displayName} ${job.material ? `${typeName(job.material)} ${job.article.split('/').slice(1).join(' ')}` : ''}`.toLowerCase().includes(words)));
  const by: Record<string, (job: Job) => string> = { name: titleOf, machine: (job) => machineOf(job.machine).name, customer: (job) => nameOf(job.person), startedAt: startOf }; const key = by[one('sort')] ?? startOf; const sign = one('direction') === 'asc' ? 1 : -1;
  const sorted = found.map((job) => [key(job), job] as const).sort(([a], [b]) => sign * a.localeCompare(b)).map(([, job]) => job);
  const page = Number(one('page') || 1); const pageSize = Number(one('pageSize') || 25);
  return { items: sorted.slice((page - 1) * pageSize, page * pageSize).map(itemOf), page, pageSize, total: sorted.length };
}
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const session = () => { const later = new Date(Date.now() + 36_000_000).toISOString(); return { idleExpiresAt: later, absoluteExpiresAt: later }; };
const somebody = () => ({ id: 'sample', permissions: Object.values(PermissionId), roles: [], person: { id: 'sample', firstName: 'Sam', lastName: 'Sample' }, authentication: { mfaSetupRequired: false }, session: session() });
export function startJobsApi() {
  setApiTransport(async (address, init) => {
    const url = new URL(address, 'http://sample'); const path = url.pathname.replace(/^\/api\/v1/, ''); const id = Number(/job-(\d+)/.exec(path)?.[1]); const job = JOBS[id - 1];
    if ((init.method ?? 'GET') !== 'GET') return /activity$/.test(path) ? json(session()) : json({ code: 'sample', message: 'This is a draft with sample data. Nothing is saved.' }, 422);
    if (/work-items$/.test(path)) return json(list(url.searchParams));
    if (/recordings$/.test(path)) return json({ items: [] });
    if (job && /order/.test(path)) { const billing = billingOf(job); return json({ orderId: billing.orderId ?? null, orderReference: billing.orderReference ?? null, orderItemId: null, amount: null, change: null, sourceChanged: false }); }
    if (job) return json(detailOf(job));
    if (/\/processes$/.test(path)) return json({ items: [...new Set(MACHINES.map((item) => item.process))].map((name) => ({ id: name, name, active: true, integration: 'none', measures: [], version: 1 })) });
    if (/\/machines$/.test(path)) return json({ items: MACHINES.map((item) => machineOf(item.id)), page: 1, pageSize: 100, total: MACHINES.length });
    if (/\/(me|current-user|auth\/me|session)$/.test(path)) return json(somebody());
    return json({ items: [], page: 1, pageSize: 25, total: 0 });
  });
}
