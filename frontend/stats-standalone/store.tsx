/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: the provider and its hook belong together */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BUILTIN, newBlock, type Doc, type Template } from './report/model';
import { compared, PERIODS, shiftOf, slice, type Compare, type DateRange, type Filter, type Slice } from './compute';

export type Selection = { period: string; range: DateRange; compare: Compare; filter: Filter };
/** Changes to a template wait in `drafts` until they are saved, also while another one is open. */
export type Reports = { templates: Template[]; drafts: Record<string, Doc>; current: string };
const KEPT = 'statistics-prototype-reports-2';
const load = (): Reports => { try { const own = JSON.parse(localStorage.getItem(KEPT) ?? '') as Reports; return { ...own, templates: [...BUILTIN, ...own.templates] }; } catch { return { templates: BUILTIN, drafts: {}, current: BUILTIN[0].id }; } };
export type State = Selection & {
  now: Slice; then: Slice | null; shift: number; periodName: string;
  set: (patch: Partial<Selection>) => void;
  reports: Reports; setReports: (change: (reports: Reports) => Reports) => void; /** Puts a picture at the end of the open report and returns its name. */ addToReport: (picture: string) => string;
};
export const StatsContext = createContext<State | null>(null);
export const useStats = () => useContext(StatsContext)!;

export function StatsStore({ children }: { children: ReactNode }) {
  const [selection, setSelection] = useState<Selection>({ period: 'semester', range: PERIODS[0].range, compare: 'year', filter: {} });
  const [reports, setReports] = useState(load);
  useEffect(() => { try { localStorage.setItem(KEPT, JSON.stringify({ ...reports, templates: reports.templates.filter((item) => !item.builtin) })); } catch { /* the viewer may not allow it; then it lasts until the page closes */ } }, [reports]);
  const addToReport = (picture: string) => { const template = reports.templates.find((item) => item.id === reports.current) ?? reports.templates[0]; const doc = reports.drafts[template.id] ?? template.doc; setReports({ ...reports, drafts: { ...reports.drafts, [template.id]: { ...doc, blocks: [...doc.blocks, newBlock('chart', { picture })] } } }); return template.name; };
  const data = useMemo(() => ({ now: slice(selection.range, selection.filter), then: compared(selection.range, selection.filter, selection.compare), shift: shiftOf(selection.range, selection.compare) }), [selection]);
  const periodName = PERIODS.find((item) => item.id === selection.period)?.label ?? 'Own dates';
  return (
    <StatsContext.Provider value={{ ...selection, ...data, periodName, set: (patch) => setSelection((old) => ({ ...old, ...patch })), reports, setReports, addToReport }}>
      {children}
    </StatsContext.Provider>
  );
}
