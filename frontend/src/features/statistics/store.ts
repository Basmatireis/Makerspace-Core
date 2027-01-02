import { createContext, useContext, useMemo } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { dateInAppTimeZone } from '../../app/dateTime';
import { readList, writeList } from '../../app/listParam';
import { useBranding } from '../branding/branding';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import {
  compared,
  COMPARES,
  FILTERS,
  periodsOn,
  shiftOf,
  slice,
  type Compare,
  type DateRange,
  type Filter,
  type Slice,
} from './compute';
import { makeDataset, type Dataset } from './data';
import { addDays, daysBetween } from './period';
import { activityQuery, draftsQuery, MAX_DAYS, statisticsKeys, templatesQuery } from './queries';
import { BUILTIN, fromServer, newBlock, type Reports, type Template } from './report/model';

export type Selection = { period: string; range: DateRange; compare: Compare; filter: Filter };
export type Brand = { name: string; logo: string | null };
/** What the pictures and reports are drawn from. */
export type Numbers = Selection & {
  data: Dataset;
  now: Slice;
  then: Slice | null;
  shift: number;
  periodName: string;
  /** Visitors are only shown with the permission for them. */
  seesVisitors: boolean;
  brand: Brand;
};
export type State = Numbers & {
  set: (patch: Partial<Selection>) => void;
  /** Saved ones, new ones that were never saved, and those that come with the app. */
  templates: Template[];
  reports: Reports;
  setReports: (change: (reports: Reports) => Reports) => void;
  /** Puts a picture at the end of the open report and returns its name. */
  addToReport: (picture: string) => string;
};
export const StatsContext = createContext<State | null>(null);
export function useStats(): State {
  const state = useContext(StatsContext);
  if (!state) throw new Error('The statistics are not loaded');
  return state;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Period, comparison and filters stand in the address, so the way back from another page leads to the same numbers. */
export function selectionOf(params: URLSearchParams, today: string): Selection {
  const periods = periodsOn(today);
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const own = DAY.test(from) && DAY.test(to) && from <= to && to <= today && daysBetween(from, to) <= MAX_DAYS;
  const preset = periods.find((item) => item.id === params.get('period')) ?? periods[0];
  const compare = COMPARES.find((item) => item.id === params.get('compare'))?.id ?? 'year';
  const filter = Object.fromEntries(
    FILTERS.map((key) => [key, readList(params.get(key))]).filter(([, ids]) => ids.length),
  );
  return own
    ? { period: 'custom', range: { from, to }, compare, filter }
    : { period: preset.id, range: preset.range, compare, filter };
}
export function paramsWith(params: URLSearchParams, selection: Selection): URLSearchParams {
  const next = new URLSearchParams(params);
  const put = (key: string, value: string) => (value ? next.set(key, value) : next.delete(key));
  const own = selection.period === 'custom';
  put('period', own || selection.period === 'semester' ? '' : selection.period);
  put('from', own ? selection.range.from : '');
  put('to', own ? selection.range.to : '');
  put('compare', selection.compare === 'year' ? '' : selection.compare);
  for (const key of FILTERS) put(key, writeList(selection.filter[key] ?? []));
  return next;
}

/** Everything the page shows, or null until the first answer is there. */
export function useStatistics() {
  const today = dateInAppTimeZone(new Date());
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { identity, assets } = useBranding();
  const seesVisitors = hasPermission(useCurrentUser(), PermissionId.attendancestatisticsread);
  const selection = useMemo(() => selectionOf(params, today), [params, today]);
  const query = useQuery({ ...activityQuery(selection.range), placeholderData: keepPreviousData });
  const saved = useQuery(templatesQuery()).data;
  const reports = useQuery(draftsQuery()).data;
  const answer = query.data;
  const data = useMemo(() => answer && makeDataset(answer.activity, today), [answer, today]);
  const { compare, filter, period } = selection;
  const numbers = useMemo<Numbers | null>(() => {
    if (!data || !answer) return null;
    const { range } = answer;
    return {
      data,
      period,
      range,
      compare,
      filter,
      now: slice(data, range, filter),
      then: compared(data, range, filter, compare),
      shift: shiftOf(range, compare),
      periodName: periodsOn(today).find((item) => item.id === period)?.label ?? 'Own dates',
      seesVisitors,
      brand: { name: identity.applicationName, logo: assets.logoUrl },
    };
  }, [data, answer, period, compare, filter, today, seesVisitors, identity.applicationName, assets.logoUrl]);
  const templates = useMemo(
    () => [...(saved?.items ?? []).map(fromServer), ...reports.locals, ...BUILTIN],
    [saved, reports.locals],
  );
  const state = useMemo<State | null>(() => {
    if (!numbers) return null;
    const setReports: State['setReports'] = (change) =>
      queryClient.setQueryData<Reports>(statisticsKeys.drafts(), (old) => (old ? change(old) : old));
    return {
      ...numbers,
      set: (patch) => setParams((old) => paramsWith(old, { ...selectionOf(old, today), ...patch }), { replace: true }),
      templates,
      reports,
      setReports,
      addToReport: (picture) => {
        const template = templates.find((item) => item.id === reports.open) ?? BUILTIN[0];
        setReports((all) => {
          const doc = all.drafts[template.id] ?? template.doc;
          const blocks = [...doc.blocks, newBlock('chart', { picture })];
          return { ...all, drafts: { ...all.drafts, [template.id]: { ...doc, blocks } } };
        });
        return template.name;
      },
    };
  }, [numbers, templates, reports, queryClient, setParams, today]);
  return { query, state, selection, today };
}
/** The steps beside the period: the semesters, as far back as there is something to see. */
export function semestersBack(today: string, firstDay: string) {
  const found: { id: string; range: DateRange }[] = [];
  let last = today;
  for (let count = 0; count < 40; count += 1) {
    const range = periodsOn(last)[0].range;
    const known = periodsOn(today).find((item) => item.range.from === range.from && item.id.includes('semester'));
    const end = count ? last : today;
    found.unshift({ id: known?.id ?? 'custom', range: { from: range.from, to: end } });
    if (range.from <= firstDay) break;
    last = addDays(range.from, -1);
  }
  return found;
}
