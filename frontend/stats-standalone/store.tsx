/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: the provider and its hook belong together */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Job } from './data';
import { BUILTIN, type Block, type Doc, type Template } from './report/model';
import { compared, PERIODS, shiftOf, slice, type Compare, type DateRange, type Filter, type Slice } from './compute';

/** An own question: what, by what, over time or not. */
export type View = { id: string; name: string; measure: string; by: string; over: 'total' | 'time' | 'weekday' | 'hour'; shared?: boolean };
export type Selection = { period: string; range: DateRange; compare: Compare; filter: Filter };
/** Changes to a template wait in `drafts` until they are saved, also while another one is open. */
export type Reports = { templates: Template[]; drafts: Record<string, Doc>; current: string };
const KEPT = 'statistics-prototype-reports';
const load = (): Reports => { try { const own = JSON.parse(localStorage.getItem(KEPT) ?? '') as Reports; return { ...own, templates: [...BUILTIN, ...own.templates] }; } catch { return { templates: BUILTIN, drafts: {}, current: 't-de' }; } };
type State = Selection & {
  now: Slice; then: Slice | null; shift: number; periodName: string;
  set: (patch: Partial<Selection>) => void;
  /** Opens the jobs behind a number. */
  jobs: { title: string; rows: Job[] } | null; showJobs: (title: string, rows: Job[]) => void; closeJobs: () => void;
  views: View[]; setViews: (change: (views: View[]) => View[]) => void;
  /** The question open in Explore; other tabs hand theirs over. */
  asked: View; ask: (view: View) => void;
  reports: Reports; setReports: (change: (reports: Reports) => Reports) => void; addToReport: (block: Block) => string;
};
const Context = createContext<State | null>(null);
export const useStats = () => useContext(Context)!;

export function StatsStore({ children }: { children: ReactNode }) {
  const [selection, setSelection] = useState<Selection>({ period: 'semester', range: PERIODS[0].range, compare: 'year', filter: {} });
  const [jobs, setJobs] = useState<State['jobs']>(null);
  const [views, setViews] = useState<View[]>([
    { id: 'v1', name: 'Failures by reason', measure: 'jobs', by: 'reason', over: 'time', shared: true },
    { id: 'v2', name: 'Charged per pricing group', measure: 'charged', by: 'group', over: 'time', shared: true },
    { id: 'v3', name: 'Busiest weekday per process', measure: 'hours', by: 'process', over: 'weekday' },
  ]);
  const [asked, ask] = useState<View>({ id: '', name: '', measure: 'jobs', by: 'process', over: 'time' });
  const [reports, setReports] = useState(load);
  useEffect(() => { try { localStorage.setItem(KEPT, JSON.stringify({ ...reports, templates: reports.templates.filter((item) => !item.builtin) })); } catch { /* the viewer may not allow it; then it lasts until the page closes */ } }, [reports]);
  const addToReport = (block: Block) => { const template = reports.templates.find((item) => item.id === reports.current) ?? reports.templates[0]; const doc = reports.drafts[template.id] ?? template.doc; setReports({ ...reports, drafts: { ...reports.drafts, [template.id]: { ...doc, blocks: [...doc.blocks, block] } } }); return template.name; };
  const data = useMemo(() => ({ now: slice(selection.range, selection.filter), then: compared(selection.range, selection.filter, selection.compare), shift: shiftOf(selection.range, selection.compare) }), [selection]);
  const periodName = PERIODS.find((item) => item.id === selection.period)?.label ?? 'Own dates';
  return (
    <Context.Provider value={{ ...selection, ...data, periodName, set: (patch) => setSelection((old) => ({ ...old, ...patch })), jobs, showJobs: (title, rows) => setJobs({ title, rows }), closeJobs: () => setJobs(null), views, setViews, asked, ask, reports, setReports, addToReport }}>
      {children}
    </Context.Provider>
  );
}
