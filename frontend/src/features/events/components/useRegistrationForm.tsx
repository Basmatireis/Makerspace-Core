import { InlineNotification, NumberInput, Toggle } from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  createEventAttendance,
  deleteEventAttendance,
  updateEventAttendance,
} from '../../../api/generated/events/events';
import type { EventAttendance } from '../../../api/generated/models';
import { eventMutationMessage } from '../errors';
import { invalidateEvents } from '../queries';
import { attendanceRules, DEFAULT_RULES, rulesInput, type SignupRules } from '../rules';
import { SignupRulesEditor } from './SignupRulesEditor';

/** What a registration belongs to: the whole event, one programme item or one shift. */
export type RegistrationTarget = { sessionId?: string; shiftId?: string; name: string };

/**
 * The settings of one registration: on or off, places and who may register. The dialog and the side panel share it;
 * when it is off only the switch shows.
 */
export function useRegistrationForm({
  eventId,
  target,
  attendance,
  idPrefix,
  onSaved,
}: {
  eventId: string;
  target: RegistrationTarget;
  attendance?: EventAttendance;
  idPrefix: string;
  onSaved?: () => void;
}) {
  const client = useQueryClient();
  const [enabled, setEnabled] = useState(Boolean(attendance));
  const [limited, setLimited] = useState(attendance ? attendance.capacity != null : true);
  const [capacity, setCapacity] = useState(attendance?.capacity ?? 20);
  const [rules, setRules] = useState<SignupRules>(attendance ? attendanceRules(attendance) : DEFAULT_RULES);
  const [dirty, setDirty] = useState(false);
  const touch =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setDirty(true);
    };
  const rolesMissing = rules.who === 'roles' && rules.roleIds.length === 0;
  const save = useMutation({
    mutationFn: async () => {
      const input = { ...rulesInput(rules), capacity: limited ? capacity : null };
      if (!enabled) {
        if (attendance) await deleteEventAttendance(eventId, attendance.id, { expectedVersion: attendance.version });
        return;
      }
      if (attendance)
        await updateEventAttendance(eventId, attendance.id, { ...input, expectedVersion: attendance.version });
      else
        await createEventAttendance(eventId, {
          ...input,
          sessionId: target.sessionId ?? null,
          shiftId: target.shiftId ?? null,
        });
    },
    onSuccess: async () => {
      await invalidateEvents(client);
      setDirty(false);
      onSaved?.();
    },
  });
  const canSave = !save.isPending && !(enabled && rolesMissing) && (enabled || Boolean(attendance));
  const fields = (
    <>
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
        id={`${idPrefix}-enabled`}
        labelText="Take registrations"
        labelA="Off"
        labelB="On"
        toggled={enabled}
        onToggle={touch(setEnabled)}
      />
      {enabled && (
        <>
          <Toggle
            id={`${idPrefix}-limited`}
            labelText="Limit places"
            labelA="Unlimited"
            labelB="Limited"
            size="sm"
            toggled={limited}
            onToggle={touch(setLimited)}
          />
          {limited && (
            <NumberInput
              id={`${idPrefix}-capacity`}
              label="Places"
              min={Math.max(1, attendance?.attendeeCount ?? 0)}
              max={100000}
              value={capacity}
              onChange={(_, { value }) => touch(setCapacity)(Number(value) || 1)}
            />
          )}
          <SignupRulesEditor
            id={`${idPrefix}-rules`}
            value={rules}
            onChange={touch(setRules)}
            invalidRoles={rolesMissing}
          />
        </>
      )}
    </>
  );
  return { fields, save, canSave, dirty };
}
