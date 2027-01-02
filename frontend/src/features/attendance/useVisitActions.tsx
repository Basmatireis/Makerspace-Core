import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { supervisedVisitCheckIn, supervisedVisitCheckOut } from '../../api/generated/attendance/attendance';
import type { Visit } from '../../api/generated/models';
import { apiErrorCode } from '../../api/http-client';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { useNotify } from '../../app/toasts';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { PersonLineById } from '../users/PersonLine';
import { fileCount } from './presentation';
import { attendanceKeys, visitFilesOptions } from './queries';

/** Somebody to check in, or with their open visit to check out. */
export type VisitPerson = { personId: string; name: string; visit?: Visit };

/**
 * Checking people in and out for them, with the question before files are lost. Render `dialog` once on the page.
 * `enabled` is off while nobody on the page can have a visit, so no files are requested.
 */
export function useVisitActions({
  enabled = true,
  onCheckedIn,
  onCheckedOut,
}: {
  enabled?: boolean;
  onCheckedIn?: (person: VisitPerson) => void;
  onCheckedOut?: (person: VisitPerson) => void;
}) {
  const user = useCurrentUser();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [leaving, setLeaving] = useState<VisitPerson | null>(null);
  const canReadFiles =
    hasPermission(user, PermissionId.attendanceread) && hasPermission(user, PermissionId.visit_filesread);
  const files = useQuery(visitFilesOptions(enabled && canReadFiles));
  const refresh = () => queryClient.invalidateQueries({ queryKey: attendanceKeys.all });

  const checkIn = useMutation({
    mutationFn: (person: VisitPerson) => supervisedVisitCheckIn({ personId: person.personId }),
    onSuccess: async (_visit, person) => {
      await refresh();
      onCheckedIn?.(person);
      notify({ kind: 'success', title: `${person.name} is checked in` });
    },
    onError: (error, person) =>
      notify({
        kind: 'error',
        title: `${person.name} is not checked in`,
        subtitle:
          apiErrorCode(error) === 'lab_rules_confirmation_required'
            ? 'They must confirm the Lab Rules at the kiosk or in the app first.'
            : error.message,
      }),
  });
  const checkOut = useMutation({
    mutationFn: (person: VisitPerson) => supervisedVisitCheckOut(person.visit?.id ?? ''),
    onSuccess: async (_visit, person) => {
      await refresh();
      setLeaving(null);
      onCheckedOut?.(person);
      notify({ kind: 'success', title: `${person.name} is checked out` });
    },
    onError: (error, person) => {
      // With the question open, the dialog shows the error itself.
      if (!leaving) notify({ kind: 'error', title: `${person.name} is not checked out`, subtitle: error.message });
    },
  });

  const filesOf = (person: VisitPerson) =>
    (files.data?.items ?? []).filter((file) => file.visitId === person.visit?.id);
  const lost = leaving ? filesOf(leaving) : [];

  return {
    files,
    filesOf,
    filesFailed: canReadFiles && files.isError,
    pendingId: checkIn.isPending
      ? checkIn.variables.personId
      : checkOut.isPending
        ? checkOut.variables.personId
        : undefined,
    checkIn: (person: VisitPerson) => checkIn.mutate(person),
    // Uploaded files are lost at check-out, so it asks first unless it knows there are none.
    checkOut: (person: VisitPerson) => {
      checkOut.reset();
      if (!files.data || filesOf(person).length > 0) setLeaving(person);
      else checkOut.mutate(person);
    },
    dialog: (
      <DestructiveActionDialog
        open={leaving !== null}
        title={`Check out ${leaving?.name ?? ''}?`}
        fate="permanent"
        confirmLabel="Check out"
        pending={checkOut.isPending}
        error={checkOut.isError ? checkOut.error.message : undefined}
        onClose={() => setLeaving(null)}
        onConfirm={() => leaving && checkOut.mutate(leaving)}
      >
        {leaving && <PersonLineById personId={leaving.personId} name={leaving.name} />}
        <p>
          {files.data
            ? `${fileCount(lost.length)} will be deleted: ${lost.map((file) => file.fileName).join(', ')}.`
            : 'Files they uploaded during this visit will be deleted.'}
        </p>
      </DestructiveActionDialog>
    ),
  };
}
