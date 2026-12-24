import { Modal } from '@carbon/react';
import type { Event, EventAttendance } from '../../../api/generated/models';
import { useRegistrationForm, type RegistrationTarget } from '../components/useRegistrationForm';

export type { RegistrationTarget } from '../components/useRegistrationForm';

/**
 * Switches attendee registration on or off for the event, a programme item or a shift and sets who may register.
 * When it is off the dialog shows only the switch.
 */
export function RegistrationDialog({
  event,
  target,
  attendance,
  onClose,
}: {
  event: Event;
  target: RegistrationTarget;
  attendance?: EventAttendance;
  onClose: () => void;
}) {
  const form = useRegistrationForm({
    eventId: event.id,
    target,
    attendance,
    idPrefix: 'ev-registration',
    onSaved: onClose,
  });
  return (
    <Modal
      open
      size="sm"
      modalHeading="Attendee registration"
      modalLabel={target.name}
      primaryButtonText={form.save.isPending ? 'Saving…' : 'Save'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={!form.canSave}
      onRequestClose={onClose}
      onRequestSubmit={() => form.save.mutate()}
    >
      <div className="ev-stack">{form.fields}</div>
    </Modal>
  );
}
