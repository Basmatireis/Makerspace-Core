import { Copy } from '@carbon/icons-react';
import {
  Button,
  InlineNotification,
  Modal,
  RadioButton,
  RadioButtonGroup,
  Stack,
  TextInput,
  Tile,
} from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  createAuthenticatedEventSignup,
  createPublicEventSignup,
} from '../../../api/generated/public-events/public-events';
import type { PublicEvent, PublicEventRequirement, PublicEventShift } from '../../../api/generated/models';
import { LegalLinks } from '../../branding/LegalLinks';
import { FieldRow } from '../components/FormSection';
import { formatLocalDate, formatTimeRange } from '../format';
import { eventMutationMessage } from '../errors';
import { eventKeys } from '../queries';
import { EmailCodeField } from './EmailCodeField';

type Values = { firstName: string; lastName: string; email: string; phone: string };
type Person = { firstName: string; lastName: string; email?: string | null; phone?: string | null };

/** Signup for one place. Signed-in members sign up themselves or someone else; visitors get a one-time management link. */
export function SignupDialog({
  event,
  shift,
  requirement,
  person,
  onClose,
}: {
  event: PublicEvent;
  shift: PublicEventShift;
  requirement: PublicEventRequirement;
  /** The signed-in member, if any. */
  person?: Person;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [signupFor, setSignupFor] = useState<'self' | 'other'>('self');
  const [managementUrl, setManagementUrl] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // Visitors without an account confirm their e-mail address with a code, or stay anonymous where allowed.
  const [anonymous, setAnonymous] = useState(false);
  const [code, setCode] = useState('');
  const visitor = !person;
  const canAnonymous = visitor && requirement.publicSignup === 'anonymous';
  const own = Boolean(person) && signupFor === 'self';
  const form = useForm<Values>({
    defaultValues: {
      firstName: person?.firstName ?? '',
      lastName: person?.lastName ?? '',
      email: person?.email ?? '',
      phone: person?.phone ?? '',
    },
  });
  const signup = useMutation({
    mutationFn: (value: Values) => {
      const request = {
        shiftId: shift.id,
        requirementId: requirement.id,
        firstName: value.firstName.trim(),
        lastName: value.lastName.trim(),
        email: value.email.trim() || null,
        phone: value.phone.trim() || null,
      };
      if (person) return createAuthenticatedEventSignup(event.publicId, { ...request, signupFor });
      if (anonymous)
        return createPublicEventSignup(event.publicId, {
          shiftId: shift.id,
          requirementId: requirement.id,
          anonymous: true,
        });
      return createPublicEventSignup(event.publicId, { ...request, emailCode: code || null });
    },
    onSuccess: async (result) => {
      setManagementUrl(result.managementUrl ? new URL(result.managementUrl, window.location.origin).toString() : null);
      setDone(true);
      await Promise.all([
        client.invalidateQueries({ queryKey: eventKeys.public(event.publicId) }),
        client.invalidateQueries({ queryKey: eventKeys.own(event.publicId) }),
      ]);
    },
  });
  const choose = (next: 'self' | 'other') => {
    setSignupFor(next);
    signup.reset();
    form.reset(
      next === 'self' && person
        ? {
            firstName: person.firstName,
            lastName: person.lastName,
            email: person.email ?? '',
            phone: person.phone ?? '',
          }
        : { firstName: '', lastName: '', email: '', phone: '' },
    );
  };
  const submit = anonymous
    ? () => {
        if (!signup.isPending) signup.mutate(form.getValues());
      }
    : form.handleSubmit((value) => {
        if (!signup.isPending) signup.mutate(value);
      });
  const errors = form.formState.errors;
  const contactRule = (_: string, values: Values) =>
    visitor ? Boolean(values.email.trim()) : Boolean(values.email.trim() || values.phone.trim());

  return (
    <Modal
      open
      size="sm"
      modalHeading="Sign up for a shift"
      modalLabel={event.title}
      primaryButtonText={done ? 'Close' : signup.isPending ? 'Signing up…' : 'Confirm signup'}
      secondaryButtonText={done ? undefined : 'Cancel'}
      passiveModal={false}
      primaryButtonDisabled={signup.isPending || (visitor && !anonymous && !done && code.length !== 6)}
      preventCloseOnClickOutside
      onRequestClose={() => {
        if (!signup.isPending) onClose();
      }}
      onRequestSubmit={() => (done ? onClose() : void submit())}
    >
      <Stack gap={5}>
        <Tile className="ev-public__shift">
          <strong>{shift.name}</strong>
          <span>
            {formatLocalDate(shift.startsAt, event.timeZone)} ·{' '}
            {formatTimeRange(shift.startsAt, shift.endsAt, event.timeZone)}
          </span>
          <span>
            {requirement.name} · {requirement.remainingCount} places left
          </span>
        </Tile>
        {signup.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Signup unavailable"
            subtitle={
              ['email_code_invalid', 'mail_unavailable', 'signup_rate_limited'].includes(
                (signup.error as { data?: { code?: string } } | null)?.data?.code ?? '',
              )
                ? eventMutationMessage(signup.error)
                : 'This place may be full, closed, already taken by you, need a role you do not have, or overlap another event shift.'
            }
          />
        )}
        {done ? (
          <>
            <InlineNotification
              kind="success"
              lowContrast
              hideCloseButton
              title="Signup confirmed"
              subtitle={
                managementUrl
                  ? 'Copy the private management link below now. It is shown only once and cannot be recovered later.'
                  : 'Your signup has been added to this event.'
              }
            />
            {managementUrl && (
              <>
                <TextInput
                  id="signup-management-link"
                  labelText="One-time management link"
                  readOnly
                  value={managementUrl}
                />
                <Button
                  type="button"
                  kind="secondary"
                  renderIcon={Copy}
                  onClick={() => void navigator.clipboard.writeText(managementUrl)}
                >
                  Copy management link
                </Button>
              </>
            )}
          </>
        ) : (
          <>
            {canAnonymous && (
              <RadioButtonGroup
                legendText="How do you want to sign up?"
                name="signup-mode"
                valueSelected={anonymous ? 'anonymous' : 'details'}
                onChange={(next) => setAnonymous(next === 'anonymous')}
              >
                <RadioButton id="signup-details" labelText="With name and e-mail" value="details" />
                <RadioButton id="signup-anonymous" labelText="Anonymously, without any details" value="anonymous" />
              </RadioButtonGroup>
            )}
            {anonymous && (
              <p className="ev-secondary">
                You are counted as a helper without any details. You cannot change or cancel the signup later.
              </p>
            )}
            {person && (
              <RadioButtonGroup
                legendText="Who are you signing up?"
                name="signup-for"
                valueSelected={signupFor}
                onChange={(next) => choose(next as 'self' | 'other')}
              >
                <RadioButton id="signup-self" labelText="Myself" value="self" />
                <RadioButton id="signup-other" labelText="Someone else" value="other" />
              </RadioButtonGroup>
            )}
            {!anonymous && (
              <>
                <FieldRow>
                  <TextInput
                    id="signup-first-name"
                    labelText="First name"
                    disabled={own}
                    invalid={Boolean(errors.firstName)}
                    invalidText="Enter a first name."
                    {...form.register('firstName', { validate: (value) => value.trim().length > 0 })}
                  />
                  <TextInput
                    id="signup-last-name"
                    labelText="Last name"
                    disabled={own}
                    invalid={Boolean(errors.lastName)}
                    invalidText="Enter a last name."
                    {...form.register('lastName', { validate: (value) => value.trim().length > 0 })}
                  />
                </FieldRow>
                {visitor ? (
                  <>
                    <input type="hidden" {...form.register('email', { validate: contactRule })} />
                    <EmailCodeField
                      publicId={event.publicId}
                      email={form.watch('email')}
                      code={code}
                      invalidEmail={Boolean(errors.email)}
                      onEmail={(value) => form.setValue('email', value, { shouldDirty: true })}
                      onCode={setCode}
                    />
                    <TextInput id="signup-phone" type="tel" labelText="Phone (optional)" {...form.register('phone')} />
                    <p className="ev-secondary">
                      We use your details only to organize this event. You receive a private link to change or cancel
                      the signup.
                    </p>
                  </>
                ) : (
                  <>
                    <FieldRow>
                      <TextInput
                        id="signup-email"
                        type="email"
                        labelText="Email"
                        invalid={Boolean(errors.email)}
                        invalidText="Enter an email address or a phone number."
                        {...form.register('email', { validate: contactRule })}
                      />
                      <TextInput id="signup-phone" type="tel" labelText="Phone" {...form.register('phone')} />
                    </FieldRow>
                    <p className="ev-secondary">
                      Provide at least one email address or phone number. We use your details only to organize this
                      event.
                    </p>
                  </>
                )}
              </>
            )}
            <LegalLinks />
          </>
        )}
      </Stack>
    </Modal>
  );
}
