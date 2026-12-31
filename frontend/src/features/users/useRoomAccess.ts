import { useEffect, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SupervisorRow } from '../../api/generated/models';
import { recordRoomAccess, withdrawRoomAccess } from '../../api/generated/supervisors/supervisors';
import { ApiError } from '../../api/http-client';
import { useNotify } from '../../app/toasts';
import { peopleKeys } from './queries';
import { staffingKeys } from './staffingQueries';

type RecordRequest = { rows: SupervisorRow[]; hasAccess: boolean; note?: string };

const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Check the connection and try again.';

/** After a change the used button is often gone; keyboard users then continue at `target`, not at the page's top. */
export function focusIfLost(target: HTMLElement | null) {
  window.setTimeout(() => {
    if (document.activeElement === null || document.activeElement === document.body)
      target?.focus({ preventScroll: true });
  });
}

/** A form that takes the place of the button that opened it starts in its first field. */
export function useFocusOnOpen() {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  return field;
}

/** Records by hand that room access was given or taken away. The confirmation toast can undo it. */
export function useRoomAccess() {
  const client = useQueryClient();
  const notify = useNotify();
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: staffingKeys.dashboards }),
      // The person page shows the same state.
      client.invalidateQueries({ queryKey: peopleKeys.details() }),
    ]);

  const withdraw = useMutation({
    mutationFn: (entryIds: string[]) => withdrawRoomAccess({ entryIds }),
    onSuccess: refresh,
    onError: async (error) => {
      await refresh();
      notify({ kind: 'error', title: 'Not undone', subtitle: errorText(error) });
    },
  });

  return useMutation({
    mutationFn: ({ rows, hasAccess, note }: RecordRequest) =>
      recordRoomAccess({
        personIds: rows.map((row) => row.personId),
        hasAccess,
        ...(note?.trim() ? { note: note.trim() } : {}),
      }),
    onSuccess: async ({ entryIds }, { rows, hasAccess }) => {
      await refresh();
      const state = hasAccess ? 'access given' : 'access taken away';
      // The server leaves people alone who already have the state, so only the new entries count.
      if (entryIds.length === 0) notify({ kind: 'info', title: 'Nothing changed', subtitle: 'Already recorded.' });
      else
        notify({
          kind: 'success',
          title: `${rows.length === 1 ? rows[0].name : `${entryIds.length} ${entryIds.length === 1 ? 'person' : 'people'}`}: ${state}`,
          action: { label: 'Undo', run: () => withdraw.mutate(entryIds) },
        });
    },
    onError: (error) => notify({ kind: 'error', title: 'Room access not recorded', subtitle: errorText(error) }),
  });
}
