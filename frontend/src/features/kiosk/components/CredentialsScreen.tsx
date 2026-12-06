import { Button, Form, InlineNotification, Stack, TextInput } from '@carbon/react';
import { ArrowLeft } from '@carbon/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { TerminalRegistrationStarted, Visit } from '../../../api/generated/models';
import { isEmailAddress } from '../../../app/email';
import { ApiError } from '../../../api/http-client';
import { useSecretMutation } from '../../../api/use-secret-mutation';
import { CodeDigits } from './CodeDigits';
import { PinKeypad } from './PinKeypad';
import {
  checkIn,
  emailCodeProblem,
  isRegistrationStarted,
  labRulesNeed,
  requestEmailCode,
  type Credentials,
  type EmailCodeProblem,
  type LabRulesNeed,
} from './checkIn';
import { useIdleCountdown } from './useIdleCountdown';
import { useKeyboardAvoidance } from '../useKeyboardAvoidance';

const emailCodeLength = 6;

const domainText = 'This domain does not receive email. Check the address for typos.';
const mailProblemText: Record<Exclude<EmailCodeProblem, 'invalid' | 'domain'>, { title: string; subtitle: string }> = {
  mail_unreachable: {
    title: 'Emails cannot be sent right now',
    subtitle: 'Please tell a supervisor: the kiosk cannot reach the mail server.',
  },
  mail_unavailable: {
    title: 'Emails cannot be sent right now',
    subtitle: 'Please tell a supervisor: sending email is switched off.',
  },
  rate_limited: { title: 'Code not sent', subtitle: 'The code could not be sent. Try again in a moment.' },
  other: { title: 'Code not sent', subtitle: 'The code could not be sent. Try again in a moment.' },
};

// Check-in at the kiosk: the person types their email address and enters the code mailed to it, the only way to check
// in. Check-out needs no sign-in; it is a tap on the name in the presence list.
export function CredentialsScreen({
  onSuccess,
  onRegistration,
  onLabRulesNeeded,
  onCancel,
}: {
  onSuccess: (result: Visit) => void;
  /** The emailed code belonged to nobody yet: the registration of a new visitor starts. */
  onRegistration?: () => void;
  /** Check-in was refused until the person deals with the Lab Rules; the credentials go on to that screen. */
  onLabRulesNeeded?: (credentials: Credentials, need: LabRulesNeed) => void;
  onCancel: () => void;
}) {
  const [identifier, setIdentifier] = useState('');
  const [secret, setSecret] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const codeInput = useRef<HTMLInputElement>(null);
  useKeyboardAvoidance();
  const idleLeft = useIdleCountdown(onCancel);
  const ready = codeSent ? secret.length === emailCodeLength : isEmailAddress(identifier);
  const label = 'Check in';

  const attendance = useSecretMutation((credentials: Credentials): Promise<Visit | TerminalRegistrationStarted> =>
    checkIn(credentials),
  );

  const sendCode = useMutation({ mutationFn: (email: string) => requestEmailCode(email) });
  const codeProblem: EmailCodeProblem | null = sendCode.isError ? emailCodeProblem(sendCode.error) : null;
  // Address problems belong to the field; everything else is about the kiosk or the moment and stands above the button.
  const fieldProblem =
    codeProblem === 'invalid' ? 'Enter a valid email address.' : codeProblem === 'domain' ? domainText : null;
  const mailProblem =
    codeProblem && codeProblem !== 'invalid' && codeProblem !== 'domain' ? mailProblemText[codeProblem] : null;

  useEffect(() => {
    if (codeSent) codeInput.current?.focus();
  }, [codeSent]);

  async function send() {
    attendance.reset();
    try {
      await sendCode.mutateAsync(identifier.trim());
      setSecret('');
      setCodeSent(true);
    } catch {
      /* rendered below */
    }
  }

  async function submit() {
    if (!ready || attendance.isPending || sendCode.isPending) return;
    if (!codeSent) {
      await send();
      return;
    }
    const credentials: Credentials = { method: 'email_code', identifier: identifier.trim(), secret };
    setSecret('');
    try {
      const result = await attendance.mutateAsync(credentials);
      setIdentifier('');
      if (isRegistrationStarted(result)) onRegistration?.();
      else onSuccess(result);
    } catch (error) {
      // The error is shown from the mutation state; the secret is already cleared. A check-in that waits for the
      // Lab Rules hands the credentials over instead: the person confirms next and the same entries are resubmitted.
      const need = labRulesNeed(error);
      if (need && onLabRulesNeeded) {
        setIdentifier('');
        attendance.reset();
        onLabRulesNeeded(credentials, need);
      }
    }
  }

  const error = attendance.isError && (
    <InlineNotification
      kind="error"
      lowContrast
      hideCloseButton
      title={`${label} failed`}
      subtitle={errorText(attendance.error)}
    />
  );
  const submitButton = (
    <Button type="submit" size="2xl" className="tablet-submit" disabled={!ready || attendance.isPending}>
      {label}
    </Button>
  );

  return (
    <Form
      className="tablet-identify"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="tablet-identify__header">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} iconDescription="Back" onClick={onCancel}>
          Back
        </Button>
      </div>

      <h1 className="tablet-identify__title">Who is arriving?</h1>

      <Stack gap={5} className="tablet-password">
        <div className={codeSent ? 'tablet-code-email tablet-code-email--sent' : 'tablet-code-email'}>
          <TextInput
            id="tablet-code-email"
            size="lg"
            type="email"
            labelText="Email"
            helperText={
              codeSent
                ? 'We sent a six-digit code to this address. It is valid for ten minutes.'
                : "Members and visitors get a code by email. New here? You'll register right after."
            }
            invalid={fieldProblem !== null}
            invalidText={fieldProblem ?? undefined}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            readOnly={codeSent}
            value={identifier}
            onChange={(event) => {
              setIdentifier(event.target.value);
              if (sendCode.isError) sendCode.reset();
            }}
          />
          {codeSent && (
            <Button
              type="button"
              kind="ghost"
              size="lg"
              onClick={() => {
                setCodeSent(false);
                setSecret('');
                attendance.reset();
              }}
            >
              Change email
            </Button>
          )}
        </div>
        {codeSent && (
          <CodeDigits
            id="tablet-email-code"
            inputRef={codeInput}
            length={emailCodeLength}
            value={secret}
            onChange={setSecret}
          />
        )}
        {codeSent && (
          <PinKeypad
            label="Code keypad"
            onDigit={(digit) => {
              setSecret((current) => (current.length < emailCodeLength ? current + digit : current));
            }}
            onBackspace={() => setSecret((current) => current.slice(0, -1))}
            onClear={() => setSecret('')}
          />
        )}
        {codeSent && (
          <p className="tablet-code-hint">
            No code? Check your spam folder and the address above. You can request up to five codes every 15 minutes.
          </p>
        )}
        {mailProblem && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title={mailProblem.title}
            subtitle={mailProblem.subtitle}
          />
        )}
        {error}
        {codeSent ? (
          <div className="tablet-code-actions">
            <Button type="button" kind="tertiary" size="2xl" disabled={sendCode.isPending} onClick={() => void send()}>
              Send a new code
            </Button>
            {submitButton}
          </div>
        ) : (
          <Button type="submit" size="2xl" className="tablet-submit" disabled={!ready || sendCode.isPending}>
            {sendCode.isPending ? 'Sending…' : 'Send code'}
          </Button>
        )}
      </Stack>

      <p className="tablet-identify__idle">
        {idleLeft <= 15
          ? `No activity — returning to the start screen in ${idleLeft} s.`
          : 'Your entries are cleared when you leave this screen.'}
      </p>
    </Form>
  );
}

// The API answers a wrong, used or expired code alike with 401.
function errorText(error: Error) {
  if (error instanceof ApiError && error.status === 401) return 'The code is not correct or has expired.';
  return error.message;
}
