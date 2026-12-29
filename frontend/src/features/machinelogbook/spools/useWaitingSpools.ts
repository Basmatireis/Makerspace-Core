import { useQuery } from '@tanstack/react-query';
import { waitingSpools, type WaitingSpool } from '../detectedSpools';
import { detectedSpoolTagsQuery, unregisteredSpoolsQuery } from '../queries';
import { useCan } from '../shared/useCan';

const REFRESH_MS = 30_000;

export const waitingKey = ({ tag, used }: WaitingSpool) =>
  used?.id ?? ['tag', tag?.machineId, tag?.unitExternalId, tag?.trayExternalId].join('-');

/** The spools that printers read and nobody registered. None without `machines.read`. */
export function useWaitingSpools(): WaitingSpool[] {
  const can = useCan();
  const allowed = can('machines.read') && can('inventory.read');
  const tags = useQuery({ ...detectedSpoolTagsQuery(), enabled: allowed, refetchInterval: REFRESH_MS });
  const used = useQuery({
    ...unregisteredSpoolsQuery(),
    enabled: allowed && can('machine_jobs.read'),
    refetchInterval: REFRESH_MS,
  });
  return allowed ? waitingSpools(tags.data?.items ?? [], used.data?.items ?? []) : [];
}
