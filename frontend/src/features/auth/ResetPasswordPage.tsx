import { useState } from 'react';
import { Button, Form, InlineNotification, Link as CarbonLink, PasswordInput, Stack, TextInput } from '@carbon/react';
import { ArrowLeft, Checkmark } from '@carbon/icons-react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import {
  completeEmailVerification,
  completeInvitation,
  completePasswordResetCode,
  requestPasswordReset,
} from '../../api/generated/authentication/authentication';
import { useSecretMutation } from '../../api/use-secret-mutation';
import { AuthenticationBrand } from './AuthenticationBrand';
import { useChallengeParameters } from './challengeParameters';
import { validatePasswordLength } from './password-validation';
import { usePageTitle } from '../branding/branding';
import { LegalLinks } from '../branding/LegalLinks';

type FormValues = { email: string; code: string; newPassword: string; confirmPassword: string };
type EmailVerificationValues = { email: string; code: string };

export function ResetPasswordPage() {
  return <PasswordChallengePage invitation={false} />;
}

export function InvitationPage() {
  return <PasswordChallengePage invitation />;
}

export function EmailVerificationPage() {
  usePageTitle('Verify email');
  const params = useChallengeParameters();
  const form = useForm<EmailVerificationValues>({
    defaultValues: { email: params.get('email') ?? '', code: params.get('code') ?? '' },
  });
  const mutation = useSecretMutation((values: EmailVerificationValues) =>
    completeEmailVerification({ ...values, code: values.code.toUpperCase() }),
  );
  const submit = form.handleSubmit(async (values) => {
    try {
      await mutation.mutateAsync(values);
    } catch {
      /* safe error below */
    }
  });
  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="email-verification-title">
        <Stack gap={7}>
          <div className="auth-card__heading">
            <AuthenticationBrand />
            <h1 id="email-verification-title" className="auth-card__title">
              Verify your login email
            </h1>
            <p className="auth-card__subtitle">Enter the single-use code sent to your local login email.</p>
          </div>
          {mutation.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Email not verified"
              subtitle="The code is invalid, expired, or has too many failed attempts."
            />
          )}
          {mutation.isSuccess ? (
            <Stack gap={6}>
              <InlineNotification
                kind="success"
                lowContrast
                hideCloseButton
                title="Email verified"
                subtitle="Your local login email is now verified."
              />
              <Button as={Link} to="/profile" renderIcon={Checkmark}>
                Return to profile
              </Button>
            </Stack>
          ) : (
            <Form onSubmit={(event) => void submit(event)}>
              <Stack gap={6}>
                <TextInput
                  id="verification-email"
                  type="email"
                  autoComplete="email"
                  labelText="Login email"
                  invalid={Boolean(form.formState.errors.email)}
                  invalidText={form.formState.errors.email?.message}
                  {...form.register('email', { required: 'Enter your login email.' })}
                />
                <TextInput
                  id="verification-code"
                  autoComplete="one-time-code"
                  labelText="Verification code"
                  maxLength={8}
                  invalid={Boolean(form.formState.errors.code)}
                  invalidText={form.formState.errors.code?.message}
                  {...form.register('code', {
                    required: 'Enter the eight-character verification code.',
                    pattern: {
                      value: /^[23456789ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz]{8}$/,
                      message: 'Enter the eight-character verification code.',
                    },
                  })}
                />
                <Button type="submit" disabled={mutation.isPending}>
                  {mutation.isPending ? 'Verifying…' : 'Verify email'}
                </Button>
              </Stack>
            </Form>
          )}
          <CarbonLink as={Link} to="/login" renderIcon={ArrowLeft}>
            Back to sign in
          </CarbonLink>
          <LegalLinks className="auth-card__legal" />
        </Stack>
      </section>
    </main>
  );
}

function PasswordChallengePage({ invitation }: { invitation: boolean }) {
  usePageTitle(invitation ? 'Complete invitation' : 'Reset password');
  const params = useChallengeParameters();
  const linkedCode = params.get('code') ?? '';
  // The link in the mail brings address and code along, so only the password is left to choose, on whatever device.
  const [linked, setLinked] = useState(Boolean(linkedCode && params.get('email')));
  const [requested, setRequested] = useState(false);
  const [enteringCode, setEnteringCode] = useState(invitation || Boolean(linkedCode));
  const requestMutation = useSecretMutation((email: string) => requestPasswordReset({ email }));
  const completeMutation = useSecretMutation((values: Pick<FormValues, 'email' | 'code' | 'newPassword'>) =>
    invitation ? completeInvitation(values) : completePasswordResetCode(values),
  );
  const {
    register,
    handleSubmit,
    getValues,
    watch,
    formState: { errors },
    reset,
  } = useForm<FormValues>({
    defaultValues: { email: params.get('email') ?? '', code: linkedCode, newPassword: '', confirmPassword: '' },
  });

  const requestCode = async () => {
    const email = getValues('email');
    if (!email) return;
    try {
      await requestMutation.mutateAsync(email);
      setRequested(true);
    } catch {
      /* generic error below */
    }
  };
  const complete = handleSubmit(async ({ email, code, newPassword }) => {
    try {
      await completeMutation.mutateAsync({ email, code: code.toUpperCase(), newPassword });
      reset();
    } catch {
      /* generic error below */
    }
  });

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="reset-title">
        <Stack gap={7}>
          <div className="auth-card__heading">
            <AuthenticationBrand />
            <h1 id="reset-title" className="auth-card__title">
              {invitation ? 'Complete your invitation' : 'Reset your password'}
            </h1>
            <p className="auth-card__subtitle">
              {linked
                ? 'Choose a new password for this account.'
                : enteringCode
                  ? 'Codes are single-use, expire after a short time, and allow five attempts.'
                  : 'We email you a link to choose a new password.'}
            </p>
          </div>

          {(requested || (enteringCode && !linked)) && !completeMutation.isSuccess && (
            <InlineNotification
              kind="info"
              lowContrast
              hideCloseButton
              title={
                invitation ? 'Enter your invitation code' : requested ? 'Check your email' : 'Enter your reset code'
              }
              subtitle={
                invitation
                  ? 'Use the code from your invitation email.'
                  : requested
                    ? 'If this account can recover by email, we sent a link. Open it on the device where you want to choose the new password. You can close this page.'
                    : 'Use the code you were given.'
              }
            />
          )}
          {requestMutation.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Request unavailable"
              subtitle="Try again later."
            />
          )}
          {completeMutation.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Unable to continue"
              subtitle={
                linked
                  ? 'The link was used already or has expired.'
                  : 'The code is invalid, expired, or has too many failed attempts.'
              }
            />
          )}

          {completeMutation.isSuccess ? (
            <Stack gap={6}>
              <InlineNotification
                kind="success"
                lowContrast
                hideCloseButton
                title={invitation ? 'Account ready' : 'Password updated'}
                subtitle="You can now sign in with your password."
              />
              <Button as={Link} to="/login" renderIcon={Checkmark}>
                Continue to sign in
              </Button>
            </Stack>
          ) : (
            <Form onSubmit={(event) => void complete(event)}>
              <Stack gap={6}>
                <TextInput
                  id="challenge-email"
                  type="email"
                  autoComplete="email"
                  labelText="Login email"
                  readOnly={linked || requested}
                  invalid={Boolean(errors.email)}
                  invalidText={errors.email?.message}
                  {...register('email', { required: 'Enter your login email.' })}
                />
                {!invitation && !enteringCode && !requested && (
                  <Button
                    type="button"
                    kind="secondary"
                    disabled={requestMutation.isPending}
                    onClick={() => void requestCode()}
                  >
                    {requestMutation.isPending ? 'Sending…' : 'Email me a reset link'}
                  </Button>
                )}
                {requested && !enteringCode && (
                  <Button type="button" kind="ghost" size="sm" onClick={() => setEnteringCode(true)}>
                    Enter the code from the email instead
                  </Button>
                )}
                {linked && !invitation && completeMutation.isError && (
                  <Button
                    type="button"
                    kind="tertiary"
                    onClick={() => {
                      completeMutation.reset();
                      setLinked(false);
                      setEnteringCode(false);
                    }}
                  >
                    Get a new link
                  </Button>
                )}
                {enteringCode && (
                  <>
                    {!linked && (
                      <TextInput
                        id="challenge-code"
                        autoComplete="one-time-code"
                        labelText={invitation ? 'Invitation code' : 'Reset code'}
                        maxLength={8}
                        invalid={Boolean(errors.code)}
                        invalidText={errors.code?.message}
                        {...register('code', {
                          required: 'Enter the eight-character code.',
                          pattern: {
                            value: /^[23456789ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz]{8}$/,
                            message: 'Enter the eight-character code.',
                          },
                        })}
                      />
                    )}
                    <PasswordInput
                      id="reset-new-password"
                      autoComplete="new-password"
                      labelText="New password"
                      helperText="Use at least 12 characters."
                      invalid={Boolean(errors.newPassword)}
                      invalidText={errors.newPassword?.message}
                      {...register('newPassword', {
                        required: 'Enter a new password.',
                        validate: validatePasswordLength,
                      })}
                    />
                    <PasswordInput
                      id="reset-confirm-password"
                      autoComplete="new-password"
                      labelText="Confirm new password"
                      invalid={Boolean(errors.confirmPassword)}
                      invalidText={errors.confirmPassword?.message}
                      {...register('confirmPassword', {
                        required: 'Confirm the new password.',
                        validate: (value) => value === watch('newPassword') || 'The passwords do not match.',
                      })}
                    />
                    <Button type="submit" disabled={completeMutation.isPending}>
                      {completeMutation.isPending
                        ? 'Updating…'
                        : invitation
                          ? 'Complete invitation'
                          : 'Update password'}
                    </Button>
                  </>
                )}
              </Stack>
            </Form>
          )}
          <CarbonLink as={Link} to="/login" renderIcon={ArrowLeft}>
            Back to sign in
          </CarbonLink>
          <LegalLinks className="auth-card__legal" />
        </Stack>
      </section>
    </main>
  );
}
