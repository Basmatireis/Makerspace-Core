import { queryOptions } from '@tanstack/react-query';
import {
  getStatisticsActivity,
  getStatisticsTrainings,
  listStatisticsReportTemplates,
} from '../../api/generated/statistics/statistics';
import { BUILTIN, type Reports } from './report/model';
import { shiftOf } from './compute';
import { addDays, type DateRange } from './period';

export const statisticsKeys = {
  all: ['statistics'] as const,
  activity: (range: DateRange) => [...statisticsKeys.all, 'activity', range.from, range.to] as const,
  trainings: (range: DateRange) => [...statisticsKeys.all, 'trainings', range.from, range.to] as const,
  templates: () => [...statisticsKeys.all, 'report-templates'] as const,
  drafts: () => [...statisticsKeys.all, 'report-drafts'] as const,
};

/** The server answers at most ten years. */
export const MAX_DAYS = 3650;
/** The period with everything it can be compared with, so that another comparison needs no new answer. The range comes along: it stays on screen until the next one has loaded. */
export const activityQuery = (range: DateRange) =>
  queryOptions({
    queryKey: statisticsKeys.activity(range),
    queryFn: async ({ signal }) => {
      const wanted = addDays(range.from, -Math.max(364, shiftOf(range, 'before')));
      const earliest = addDays(range.to, -MAX_DAYS);
      const from = wanted > earliest ? wanted : earliest;
      return { range, activity: await getStatisticsActivity({ from, to: range.to }, { signal }) };
    },
    staleTime: 60_000,
  });
export const trainingsQuery = (range: DateRange) =>
  queryOptions({
    queryKey: statisticsKeys.trainings(range),
    queryFn: ({ signal }) => getStatisticsTrainings(range, { signal }),
    staleTime: 60_000,
  });
export const templatesQuery = () =>
  queryOptions({
    queryKey: statisticsKeys.templates(),
    queryFn: ({ signal }) => listStatisticsReportTemplates({ signal }),
  });
/** Unsaved reports live as long as the sign-in: signing out empties the cache. */
export const draftsQuery = () =>
  queryOptions({
    queryKey: statisticsKeys.drafts(),
    queryFn: (): Reports => ({ locals: [], drafts: {}, open: BUILTIN[0].id }),
    initialData: (): Reports => ({ locals: [], drafts: {}, open: BUILTIN[0].id }),
    staleTime: Infinity,
    gcTime: Infinity,
  });
