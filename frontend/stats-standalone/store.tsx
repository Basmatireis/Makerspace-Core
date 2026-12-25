/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: the provider and its hook belong together */
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Job } from './data';
import { compared, PERIODS, shiftOf, slice, type Compare, type DateRange, type Filter, type Slice } from './compute';

/** An own question: what, by what, over time or not. */
export type View = { id: string; name: string; measure: string; by: string; over: 'total' | 'time' | 'weekday' | 'hour'; pinned?: boolean; shared?: boolean };
export type Selection = { period: string; range: DateRange; compare: Compare; filter: Filter };
type State = Selection & {
  now: Slice; then: Slice | null; shift: number; periodName: string;
  set: (patch: Partial<Selection>) => void;
  /** Opens the jobs behind a number. */
  jobs: { title: string; rows: Job[] } | null; showJobs: (title: string, rows: Job[]) => void; closeJobs: () => void;
  views: View[]; setViews: (change: (views: View[]) => View[]) => void;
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
  const data = useMemo(() => ({ now: slice(selection.range, selection.filter), then: compared(selection.range, selection.filter, selection.compare), shift: shiftOf(selection.range, selection.compare) }), [selection]);
  const periodName = PERIODS.find((item) => item.id === selection.period)?.label ?? 'Own dates';
  return (
    <Context.Provider value={{ ...selection, ...data, periodName, set: (patch) => setSelection((old) => ({ ...old, ...patch })), jobs, showJobs: (title, rows) => setJobs({ title, rows }), closeJobs: () => setJobs(null), views, setViews }}>
      {children}
    </Context.Provider>
  );
}
