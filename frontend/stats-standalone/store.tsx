/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: the provider and its hook belong together */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BUILTIN, type Doc, type Template } from './report/model';
import { compared, PERIODS, shiftOf, slice, type Compare, type DateRange, type Filter, type Slice } from './compute';

/** What a chart of the report shows: what, by what, over time or not. */
export type View = { measure: string; by: string; over: 'total' | 'time' | 'weekday' | 'hour' };
export type Selection = { period: string; range: DateRange; compare: Compare; filter: Filter };
/** Changes to a template wait in `drafts` until they are saved, also while another one is open. */
export type Reports = { templates: Template[]; drafts: Record<string, Doc>; current: string };
const KEPT = 'statistics-prototype-reports';
const load = (): Reports => { try { const own = JSON.parse(localStorage.getItem(KEPT) ?? '') as Reports; return { ...own, templates: [...BUILTIN, ...own.templates] }; } catch { return { templates: BUILTIN, drafts: {}, current: 't-de' }; } };
type State = Selection & {
  now: Slice; then: Slice | null; shift: number; periodName: string;
  set: (patch: Partial<Selection>) => void;
  reports: Reports; setReports: (change: (reports: Reports) => Reports) => void;
};
const Context = createContext<State | null>(null);
export const useStats = () => useContext(Context)!;

export function StatsStore({ children }: { children: ReactNode }) {
  const [selection, setSelection] = useState<Selection>({ period: 'semester', range: PERIODS[0].range, compare: 'year', filter: {} });
  const [reports, setReports] = useState(load);
  useEffect(() => { try { localStorage.setItem(KEPT, JSON.stringify({ ...reports, templates: reports.templates.filter((item) => !item.builtin) })); } catch { /* the viewer may not allow it; then it lasts until the page closes */ } }, [reports]);
  const data = useMemo(() => ({ now: slice(selection.range, selection.filter), then: compared(selection.range, selection.filter, selection.compare), shift: shiftOf(selection.range, selection.compare) }), [selection]);
  const periodName = PERIODS.find((item) => item.id === selection.period)?.label ?? 'Own dates';
  return (
    <Context.Provider value={{ ...selection, ...data, periodName, set: (patch) => setSelection((old) => ({ ...old, ...patch })), reports, setReports }}>
      {children}
    </Context.Provider>
  );
}
