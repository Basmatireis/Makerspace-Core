import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ApiError, apiErrorCode } from '../../../api/http-client';
import { useLatestCallback } from '../../../app/useLatestCallback';
import { kioskStaffKeys } from './queries';

const isLocked = (error: unknown) =>
  error instanceof ApiError && error.status === 401 && apiErrorCode(error) === 'kiosk_staff_locked';

/**
 * Locks the staff area when the server refuses one of its requests because the unlock ended. Subscribing to the caches
 * is the one place that sees every refused query and mutation keyed under kioskStaffKeys.all.
 */
export function useLockOnRefusal(onLocked: () => void) {
  const queryClient = useQueryClient();
  const locked = useLatestCallback(onLocked);
  useEffect(() => {
    const ours = (key: readonly unknown[] | undefined) =>
      key?.[0] === kioskStaffKeys.all[0] && key[1] === kioskStaffKeys.all[1];
    const queries = queryClient.getQueryCache().subscribe((event) => {
      if (ours(event.query.queryKey) && isLocked(event.query.state.error)) locked();
    });
    const mutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.mutation && ours(event.mutation.options.mutationKey) && isLocked(event.mutation.state.error)) locked();
    });
    return () => {
      queries();
      mutations();
    };
  }, [queryClient, locked]);
}
