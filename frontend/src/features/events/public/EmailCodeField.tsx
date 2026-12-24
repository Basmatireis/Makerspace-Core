import { Button, TextInput } from '@carbon/react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { requestPublicEventEmailCode } from '../../../api/generated/public-events/public-events';
import { eventMutationMessage } from '../errors';

/**
 * E-mail address plus the code mailed to it. Signups without an account confirm their address this way; the code is
 * sent on request and checked when the form is submitted.
 */
export function EmailCodeField({
  publicId,
  email,
  code,
  onEmail,
  onCode,
  invalidEmail = false,
}: {
  publicId: string;
  email: string;
  code: string;
  onEmail: (value: string) => void;
  onCode: (value: string) => void;
  invalidEmail?: boolean;
}) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => requestPublicEventEmailCode(publicId, { email: email.trim() }),
    onSuccess: () => setSentTo(email.trim()),
  });
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const sent = sentTo !== null && sentTo === email.trim();
  return (
    <div className="ev-stack">
      <div className="ev-code-row">
        <TextInput
          id="signup-email"
          type="email"
          labelText="E-mail"
          value={email}
          invalid={invalidEmail || send.isError}
          invalidText={send.isError ? eventMutationMessage(send.error) : 'Enter your e-mail address.'}
          onChange={(e) => onEmail(e.target.value)}
        />
        <Button kind="tertiary" size="md" disabled={!valid || send.isPending} onClick={() => send.mutate()}>
          {send.isPending ? 'Sending…' : sent ? 'Send again' : 'Send code'}
        </Button>
      </div>
      {sent && (
        <TextInput
          id="signup-code"
          labelText="Code from the e-mail"
          helperText={`We sent a 6-digit code to ${sentTo}. It is valid for 15 minutes.`}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => onCode(e.target.value.replace(/\D/g, ''))}
        />
      )}
    </div>
  );
}
