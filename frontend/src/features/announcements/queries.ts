import { queryOptions } from '@tanstack/react-query';
import { listAnnouncements } from '../../api/generated/announcements/announcements';

export const announcementsKey = ['announcements'] as const;

export const announcementsQuery = () =>
  queryOptions({ queryKey: announcementsKey, queryFn: ({ signal }) => listAnnouncements({ signal }) });
