import { queryOptions } from '@tanstack/react-query';
import { getPersonalDashboard } from '../../api/generated/dashboard/dashboard';
import { getOpenDay } from '../../api/generated/open-days/open-days';
import { getOwnLaborordnungStatus } from '../../api/generated/laborordnung/laborordnung';
import { getPersonMakerspaceStatus } from '../../api/generated/people/people';
import { listPublicOpenDays } from '../../api/generated/public-open-days/public-open-days';

export const dashboardKeys = {
  all: ['dashboard'] as const,
  personal: () => [...dashboardKeys.all, 'me'] as const,
  /** Below `personal`, so joining or leaving refreshes it too. */
  openDay: (id: string) => [...dashboardKeys.personal(), 'open-day', id] as const,
  /** Below `personal` too: signing up can be what earns the access again. */
  roomAccess: () => [...dashboardKeys.personal(), 'room-access'] as const,
  labRules: () => [...dashboardKeys.all, 'lab-rules'] as const,
  publicOpenDays: () => [...dashboardKeys.all, 'public-open-days'] as const,
};

export const personalDashboardOptions = queryOptions({
  queryKey: dashboardKeys.personal(),
  queryFn: ({ signal }) => getPersonalDashboard({ signal }),
});

export const openDayOptions = (id: string) =>
  queryOptions({ queryKey: dashboardKeys.openDay(id), queryFn: ({ signal }) => getOpenDay(id, { signal }) });

/** What the signed-in person needs for room access; only asked for when they are recorded to have none. */
export const ownRoomAccessOptions = (personId: string) =>
  queryOptions({
    queryKey: dashboardKeys.roomAccess(),
    queryFn: ({ signal }) => getPersonMakerspaceStatus(personId, { signal }),
  });

export const ownLabRulesOptions = queryOptions({
  queryKey: dashboardKeys.labRules(),
  queryFn: ({ signal }) => getOwnLaborordnungStatus({ signal }),
});

export const publicOpenDaysOptions = queryOptions({
  queryKey: dashboardKeys.publicOpenDays(),
  queryFn: ({ signal }) => listPublicOpenDays({ signal }),
});
