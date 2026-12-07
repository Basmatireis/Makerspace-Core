import { InlineNotification, Modal, NumberInput, Toggle } from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  createEventAttendance,
  deleteEventAttendance,
  updateEventAttendance,
} from '../../../api/generated/events/events';
import type { Event, EventAttendance } from '../../../api/generated/models';
import { SignupRulesEditor } from '../components/SignupRulesEditor';
import { eventMutationMessage } from '../errors';
import { invalidateEvents } from '../queries';
import { attendanceRules, DEFAULT_RULES, rulesInput, type SignupRules } from '../rules';

/** What a registration belongs to: the whole event, one programme item or one shift. */
export type RegistrationTarget = { sessionId?: string; shiftId?: string; name: string };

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
  const client = useQueryClient();
  const [enabled, setEnabled] = useState(Boolean(attendance));
  const [limited, setLimited] = useState(attendance ? attendance.capacity != null : true);
  const [capacity, setCapacity] = useState(attendance?.capacity ?? 20);
  const [rules, setRules] = useState<SignupRules>(attendance ? attendanceRules(attendance) : DEFAULT_RULES);
  const rolesMissing = rules.who === 'roles' && rules.roleIds.length === 0;
  const save = useMutation({
    mutationFn: async () => {
      const input = { ...rulesInput(rules), capacity: limited ? capacity : null };
      if (!enabled) {
        if (attendance) await deleteEventAttendance(event.id, attendance.id, { expectedVersion: attendance.version });
        return;
      }
      if (attendance)
        await updateEventAttendance(event.id, attendance.id, { ...input, expectedVersion: attendance.version });
      else
        await createEventAttendance(event.id, {
          ...input,
          sessionId: target.sessionId ?? null,
          shiftId: target.shiftId ?? null,
        });
    },
    onSuccess: async () => {
      await invalidateEvents(client);
      onClose();
    },
  });
  return (
    <Modal
      open
      size="sm"
      modalHeading="Attendee registration"
      modalLabel={target.name}
      primaryButtonText={save.isPending ? 'Saving…' : 'Save'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={save.isPending || (enabled && rolesMissing) || (!enabled && !attendance)}
      onRequestClose={onClose}
      onRequestSubmit={() => save.mutate()}
    >
      <div className="ev-stack">
        {save.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Not saved"
            subtitle={eventMutationMessage(save.error)}
          />
        )}
        <Toggle
          id="ev-registration-enabled"
          labelText="Take registrations"
          labelA="Off"
          labelB="On"
          toggled={enabled}
          onToggle={setEnabled}
        />
        {enabled && (
          <>
            <Toggle
              id="ev-registration-limited"
              labelText="Limit places"
              labelA="Unlimited"
              labelB="Limited"
              size="sm"
              toggled={limited}
              onToggle={setLimited}
            />
            {limited && (
              <NumberInput
                id="ev-registration-capacity"
                label="Places"
                min={Math.max(1, attendance?.attendeeCount ?? 0)}
                max={100000}
                value={capacity}
                onChange={(_, { value }) => setCapacity(Number(value) || 1)}
              />
            )}
            <SignupRulesEditor
              id="ev-registration-rules"
              value={rules}
              onChange={setRules}
              invalidRoles={rolesMissing}
            />
          </>
        )}
      </div>
    </Modal>
  );
}
