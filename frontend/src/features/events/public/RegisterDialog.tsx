import { Copy } from '@carbon/icons-react';
import { Button, InlineNotification, Modal, RadioButton, RadioButtonGroup, Stack, TextInput } from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { createPublicEventRegistration } from '../../../api/generated/public-events/public-events';
import type { PublicEvent, PublicEventAttendance } from '../../../api/generated/models';
import { LegalLinks } from '../../branding/LegalLinks';
import { FieldRow } from '../components/FormSection';
import { eventMutationMessage } from '../errors';
import { eventKeys } from '../queries';
import { EmailCodeField } from './EmailCodeField';

/**
 * Registration as an attendee on the public page: anonymously where allowed, otherwise with a name and an e-mail
 * address confirmed by code. Registrations with an e-mail address get a one-time link to cancel.
 */
export function RegisterDialog({
  event,
  attendance,
  title,
  onClose,
}: {
  event: PublicEvent;
  attendance: PublicEventAttendance;
  /** What the registration is for: the event, a programme item or a shift. */
  title: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const canAnonymous = attendance.publicSignup === 'anonymous';
  const [copied, setCopied] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [managementUrl, setManagementUrl] = useState<string | null>(null);
  const [mailed, setMailed] = useState(false);
  const [done, setDone] = useState(false);
  const register = useMutation({
    mutationFn: () =>
      createPublicEventRegistration(
        event.publicId,
        attendance.id,
        anonymous
          ? { anonymous: true }
          : {
              anonymous: false,
              firstName: firstName.trim(),
              lastName: lastName.trim(),
              email: email.trim(),
              emailCode: code,
            },
      ),
    onSuccess: async (result) => {
      setManagementUrl(result.managementUrl ? new URL(result.managementUrl, window.location.origin).toString() : null);
      setMailed(result.confirmationSent ?? false);
      setDone(true);
      await client.invalidateQueries({ queryKey: eventKeys.public(event.publicId) });
    },
  });
  const ready =
    anonymous || (firstName.trim() && lastName.trim() && /^[^\s@]+@[^\s@]+$/.test(email.trim()) && code.length === 6);

  return (
    <Modal
      open
      size="sm"
      modalHeading="Register"
      modalLabel={title}
      primaryButtonText={done ? 'Close' : register.isPending ? 'Registering…' : 'Register'}
      secondaryButtonText={done ? undefined : 'Cancel'}
      primaryButtonDisabled={!done && (!ready || register.isPending)}
      preventCloseOnClickOutside
      onRequestClose={() => {
        if (!register.isPending) onClose();
      }}
      onRequestSubmit={() => (done ? onClose() : register.mutate())}
    >
      <Stack gap={5}>
        {register.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Registration failed"
            subtitle={eventMutationMessage(register.error)}
          />
        )}
        {done ? (
          <>
            <InlineNotification
              kind="success"
              lowContrast
              hideCloseButton
              title="You are registered"
              subtitle={
                !managementUrl
                  ? 'You are counted as an attendee.'
                  : mailed
                    ? 'We sent you an e-mail with the details and the private link below. Use the link to cancel.'
                    : 'Copy the private link below now if you may need to cancel. It is shown only once.'
              }
            />
            {managementUrl && (
              <>
                <TextInput id="register-management-link" labelText="Link to cancel" readOnly value={managementUrl} />
                <Button
                  type="button"
                  kind="secondary"
                  renderIcon={Copy}
                  onClick={() => {
                    navigator.clipboard.writeText(managementUrl).then(
                      () => setCopied(true),
                      () => setCopied(false),
                    );
                  }}
                >
                  {copied ? 'Copied' : 'Copy link'}
                </Button>
              </>
            )}
          </>
        ) : (
          <>
            {attendance.freePlaces != null && <p className="ev-secondary">{attendance.freePlaces} places left</p>}
            {canAnonymous && (
              <RadioButtonGroup
                legendText="How do you want to register?"
                name="register-mode"
                valueSelected={anonymous ? 'anonymous' : 'details'}
                onChange={(next) => setAnonymous(next === 'anonymous')}
              >
                <RadioButton id="register-details" labelText="With name and e-mail" value="details" />
                <RadioButton id="register-anonymous" labelText="Anonymously, without any details" value="anonymous" />
              </RadioButtonGroup>
            )}
            {anonymous ? (
              <p className="ev-secondary">
                You are counted as an attendee without any details. You cannot cancel the registration later.
              </p>
            ) : (
              <>
                <FieldRow>
                  <TextInput
                    id="register-first-name"
                    labelText="First name"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                  />
                  <TextInput
                    id="register-last-name"
                    labelText="Last name"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                  />
                </FieldRow>
                <EmailCodeField
                  publicId={event.publicId}
                  email={email}
                  code={code}
                  onEmail={setEmail}
                  onCode={setCode}
                />
                <p className="ev-secondary">
                  We use your details only to organize this event. You receive a private link to cancel.
                </p>
              </>
            )}
            <LegalLinks />
          </>
        )}
      </Stack>
    </Modal>
  );
}
