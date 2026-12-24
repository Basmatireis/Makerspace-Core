import { Button } from '@carbon/react';
import type { EventAttendance } from '../../../api/generated/models';
import { DetailPanelSection } from '../../../app/components/DetailPanel';
import { useRegistrationForm, type RegistrationTarget } from './useRegistrationForm';

/** The registration settings inline in a side panel, with their own Save button. */
export function RegistrationSettings({
  eventId,
  target,
  attendance,
}: {
  eventId: string;
  target: RegistrationTarget;
  attendance?: EventAttendance;
}) {
  // A new form for each target and each saved version, so it always starts from what is stored.
  return (
    <RegistrationSettingsForm
      key={`${target.sessionId ?? target.shiftId ?? 'event'}:${attendance?.id ?? 'none'}:${attendance?.version ?? 0}`}
      eventId={eventId}
      target={target}
      attendance={attendance}
    />
  );
}

function RegistrationSettingsForm({
  eventId,
  target,
  attendance,
}: {
  eventId: string;
  target: RegistrationTarget;
  attendance?: EventAttendance;
}) {
  const form = useRegistrationForm({
    eventId,
    target,
    attendance,
    idPrefix: `evl-reg-${target.sessionId ?? target.shiftId ?? 'event'}`,
  });
  return (
    <DetailPanelSection title="Registration">
      <div className="ev-stack evl-reg-settings">
        {form.fields}
        {form.dirty && (
          <div>
            <Button size="sm" disabled={!form.canSave} onClick={() => form.save.mutate()}>
              {form.save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        )}
      </div>
    </DetailPanelSection>
  );
}
