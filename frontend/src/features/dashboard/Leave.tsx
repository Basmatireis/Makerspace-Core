import { IconButton, InlineNotification, Modal } from '@carbon/react';
import { Logout } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ComingUpItem } from '../../api/generated/models';
import { leaveOpenDay } from '../../api/generated/open-days/open-days';
import { cancelEventAttendee, leaveEventPosition } from '../../api/generated/events/events';
import { invalidateEvents } from '../events/queries';
import { leaveTexts, when } from './format';
import { dashboardKeys } from './queries';

/** Leaves the open day or shift, or cancels the registration. */
function leaveItem(item: ComingUpItem): Promise<unknown> {
  if (item.kind === 'open_day') return leaveOpenDay(item.openDayId!, { timeslotId: item.timeslotId! });
  if (item.kind === 'event_registration') return cancelEventAttendee(item.eventId!, item.id);
  return leaveEventPosition(item.eventId!, item.id, { expectedVersion: item.assignmentVersion! });
}

const actionOn = (item: ComingUpItem) => {
  if (item.kind === 'open_day') return 'Leave open day';
  return item.kind === 'event_registration' ? `Cancel registration for ${item.title}` : `Leave ${item.title}`;
};

/** The small door icon next to what the person is signed up for. */
export function LeaveButton({ item, now, onLeave }: { item: ComingUpItem; now: number; onLeave: () => void }) {
  return (
    <IconButton
      kind="ghost"
      size="sm"
      align="left"
      label={`${actionOn(item)} ${when(item.startsAt, item.endsAt, now)}`}
      onClick={onLeave}
    >
      <Logout />
    </IconButton>
  );
}

/** Confirms leaving an open-day timeslot or event shift, or cancelling a registration; the dashboard reloads afterwards. */
export function LeaveModal({ item, now, onClose }: { item: ComingUpItem | null; now: number; onClose: () => void }) {
  const client = useQueryClient();
  const leave = useMutation({
    mutationFn: leaveItem,
    onSuccess: async (_, target) => {
      onClose();
      await (target.kind === 'open_day'
        ? client.invalidateQueries({ queryKey: dashboardKeys.personal() })
        : invalidateEvents(client));
    },
  });
  const texts = leaveTexts[item?.kind ?? 'open_day'];
  return (
    <Modal
      open={item !== null}
      danger
      size="xs"
      modalHeading={texts.heading}
      primaryButtonText={leave.isPending ? texts.busy : texts.action}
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
          {item.title}: {when(item.startsAt, item.endsAt, now)}. {texts.hint}
        </p>
      )}
      {leave.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title={texts.error}
          subtitle="Reload the page and try again."
        />
      )}
    </Modal>
  );
}
