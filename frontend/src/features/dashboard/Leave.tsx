import { IconButton, InlineNotification, Modal } from '@carbon/react';
import { Logout } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ComingUpItem } from '../../api/generated/models';
import { leaveOpenDay } from '../../api/generated/open-days/open-days';
import { leaveEventPosition } from '../../api/generated/events/events';
import { invalidateEvents } from '../events/queries';
import { when } from './format';
import { dashboardKeys } from './queries';

const nameOf = (item: ComingUpItem) => (item.kind === 'open_day' ? 'open day' : item.title);

/** The small door icon next to an open day or event shift the person holds. */
export function LeaveButton({ item, now, onLeave }: { item: ComingUpItem; now: number; onLeave: () => void }) {
  return (
    <IconButton
      kind="ghost"
      size="sm"
      align="left"
      label={`Leave ${nameOf(item)} ${when(item.startsAt, item.endsAt, now)}`}
      onClick={onLeave}
    >
      <Logout />
    </IconButton>
  );
}

/** Confirms leaving an open-day timeslot or an event shift; the dashboard reloads afterwards. */
export function LeaveModal({ item, now, onClose }: { item: ComingUpItem | null; now: number; onClose: () => void }) {
  const client = useQueryClient();
  const leave = useMutation({
    mutationFn: (target: ComingUpItem) =>
      target.kind === 'open_day'
        ? leaveOpenDay(target.openDayId!, { timeslotId: target.timeslotId! })
        : leaveEventPosition(target.eventId!, target.id, { expectedVersion: target.assignmentVersion! }),
    onSuccess: async (_, target) => {
      onClose();
      await (target.kind === 'open_day'
        ? client.invalidateQueries({ queryKey: dashboardKeys.personal() })
        : invalidateEvents(client));
    },
  });
  const shift = item?.kind === 'event_shift';
  return (
    <Modal
      open={item !== null}
      danger
      size="xs"
      modalHeading={shift ? 'Leave this shift?' : 'Leave this open day?'}
      primaryButtonText={leave.isPending ? 'Leaving…' : shift ? 'Leave shift' : 'Leave open day'}
      secondaryButtonText="Stay signed up"
      primaryButtonDisabled={leave.isPending}
      onRequestClose={() => {
        leave.reset();
        onClose();
      }}
      onRequestSubmit={() => {
        if (item) leave.mutate(item);
      }}
    >
      {item && (
        <p>
          {item.title}: {when(item.startsAt, item.endsAt, now)}.{' '}
          {shift ? 'Your place is open for others again.' : 'The Leitung sees the open place on the staffing page.'}
        </p>
      )}
      {leave.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title={shift ? 'Could not leave the shift' : 'Could not leave the open day'}
          subtitle="Reload the page and try again."
        />
      )}
    </Modal>
  );
}
