import { useMutation, useQueryClient } from '@tanstack/react-query';
import { joinEventPosition, leaveEventPosition } from '../../../api/generated/events/events';
import type { EventMyAssignment, EventParticipationPosition } from '../../../api/generated/models';
import { useNotify } from '../../../app/toasts';
import { eventMutationMessage } from '../errors';
import { invalidateEvents } from '../queries';
import { timeRange } from '../../opendays/model/dates';
import type { ShiftRef } from './model';

/**
 * One click joins or leaves, without a dialog: the toast offers Undo instead, which is quicker for the common case and
 * still forgiving for a mis-click.
 */
export function useJoinLeave() {
  const client = useQueryClient();
  const notify = useNotify();
  const join = useMutation({
    mutationFn: ({ ref, position }: { ref: ShiftRef; position: EventParticipationPosition }) =>
      joinEventPosition(ref.event.eventId, ref.shift.id, position.id),
    onSuccess: async (assignment, { ref, position }) => {
      await invalidateEvents(client);
      notify({
        kind: 'success',
        title: `You're in: ${ref.shift.name}`,
        subtitle: `${position.name} · ${ref.event.eventName}, ${timeRange(ref.shift.startsAt, ref.shift.endsAt)}`,
        action: { label: 'Undo', run: () => leave.mutate({ ref, assignment, undo: true }) },
      });
    },
    onError: (error) => notify({ kind: 'error', title: 'Could not join', subtitle: eventMutationMessage(error) }),
  });
  const leave = useMutation({
    mutationFn: ({ ref, assignment }: { ref: ShiftRef; assignment: EventMyAssignment; undo?: boolean }) =>
      leaveEventPosition(ref.event.eventId, assignment.assignmentId, { expectedVersion: assignment.version }),
    onSuccess: async (_, { ref, assignment, undo }) => {
      await invalidateEvents(client);
      if (undo) return;
      const position = ref.shift.positions.find((item) => item.id === assignment.requirementId);
      notify({
        kind: 'info',
        title: `You left ${ref.shift.name}`,
        subtitle: `Your place as ${assignment.requirementName} is open again.`,
        action: position ? { label: 'Undo', run: () => join.mutate({ ref, position }) } : undefined,
      });
    },
    onError: (error) => notify({ kind: 'error', title: 'Could not leave', subtitle: eventMutationMessage(error) }),
  });
  return { join, leave, pending: join.isPending || leave.isPending };
}
