import {
  Button,
  ComposedModal,
  Form,
  InlineNotification,
  ModalBody,
  ModalFooter,
  ModalHeader,
  PasswordInput,
  Stack,
  TextInput,
} from '@carbon/react';
import { ApiError } from '../../../api/http-client';
import type { AuthIdentitySummary, Person } from '../../../api/generated/models';
import { validatePasswordLength } from '../../auth/password-validation';
import type { PersonDetailActions } from './usePersonDetailActions';
import { namedPerson } from '../personAddress';
import { PersonLine } from '../PersonLine';

/** Server rejections of a password (policy, common password, stale account) are shown as the server words them. */
function passwordErrorMessage(error: unknown): string {
  if (error instanceof ApiError && [400, 403, 409, 422].includes(error.status) && error.message) {
    return error.message;
  }
  return 'Review the password and try again.';
}

/** Dialogs that create an account or set its login email or password. */
export function AccountDialogs({
  person,
  passwordIdentity,
  ctrl,
}: {
  person: Person;
  passwordIdentity: AuthIdentitySummary | undefined;
  ctrl: PersonDetailActions;
}) {
  const {
    createAccountOpen,
    setCreateAccountOpen,
    accountCreateForm,
    submitCreateAccount,
    createAccountMutation,
    loginEmailModalOpen,
    setLoginEmailModalOpen,
    accountEmailForm,
    submitEmail,
    emailMutation,
    passwordModalOpen,
    setPasswordModalOpen,
    accountPasswordForm,
    submitPassword,
    passwordMutation,
  } = ctrl;

  return (
    <>
      <ComposedModal aria-label="Create account" open={createAccountOpen} onClose={() => setCreateAccountOpen(false)}>
        <ModalHeader title="Create account" />
        <ModalBody>
          <Form id="create-account-form" onSubmit={(event) => void submitCreateAccount(event)}>
            <Stack gap={5}>
              <PersonLine person={namedPerson(person)} personId={person.id} />
              <p>
                Create an active application account for this person. Authentication methods can be configured
                afterwards; without one, the person cannot sign in. Every account has an email, which is also the
                address used for password login.
              </p>
              {createAccountMutation.isError && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  hideCloseButton
                  title="Account not created"
                  subtitle="Check the email and try again. It may already be used by another account."
                />
              )}
              <TextInput
                id="new-account-email"
                type="email"
                labelText="Email"
                helperText="The address this person logs in with. It becomes the person's email."
                invalid={Boolean(accountCreateForm.formState.errors.loginEmail)}
                invalidText={accountCreateForm.formState.errors.loginEmail?.message}
                {...accountCreateForm.register('loginEmail', { required: 'Enter an email address.' })}
              />
            </Stack>
          </Form>
        </ModalBody>
        <ModalFooter>
          <Button kind="secondary" onClick={() => setCreateAccountOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form="create-account-form" disabled={createAccountMutation.isPending}>
            Create account
          </Button>
        </ModalFooter>
      </ComposedModal>

      <ComposedModal
        aria-label={passwordIdentity ? 'Change email' : 'Set login email'}
        open={loginEmailModalOpen}
        onClose={() => {
          accountEmailForm.reset({ loginEmail: passwordIdentity?.displayIdentifier ?? person.email ?? '' });
          emailMutation.reset();
          setLoginEmailModalOpen(false);
        }}
      >
        <ModalHeader title={passwordIdentity ? 'Change email' : 'Set login email'} />
        <ModalBody>
          <Form id="account-login-email-form" onSubmit={(event) => void submitEmail(event)}>
            <Stack gap={5}>
              <PersonLine person={namedPerson(person)} personId={person.id} />
              <p>
                This is the person's email and the address used for password login. Changing it signs the person out of
                existing sessions and invalidates pending password links.
              </p>
              {emailMutation.isError && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  hideCloseButton
                  title="Email not updated"
                  subtitle="The email may already be in use or the account may have changed."
                />
              )}
              <TextInput
                id="account-login-email"
                type="email"
                labelText="Email"
                invalid={Boolean(accountEmailForm.formState.errors.loginEmail)}
                invalidText={accountEmailForm.formState.errors.loginEmail?.message}
                {...accountEmailForm.register('loginEmail', { required: 'Enter an email address.' })}
              />
            </Stack>
          </Form>
        </ModalBody>
        <ModalFooter>
          <Button
            kind="secondary"
            onClick={() => {
              accountEmailForm.reset({ loginEmail: passwordIdentity?.displayIdentifier ?? person.email ?? '' });
              emailMutation.reset();
              setLoginEmailModalOpen(false);
            }}
          >
            Cancel
          </Button>
          <Button type="submit" form="account-login-email-form" disabled={emailMutation.isPending}>
            {emailMutation.isPending ? 'Saving…' : 'Save'}
          </Button>
        </ModalFooter>
      </ComposedModal>

      <ComposedModal
        aria-label="Set password"
        open={passwordModalOpen}
        onClose={() => {
          accountPasswordForm.reset();
          passwordMutation.reset();
          setPasswordModalOpen(false);
        }}
      >
        <ModalHeader title="Set password" />
        <ModalBody>
          <Form id="set-account-password-form" onSubmit={(event) => void submitPassword(event)}>
            <Stack gap={5}>
              <PersonLine person={namedPerson(person)} personId={person.id} />
              {passwordMutation.isError && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  hideCloseButton
                  title="Password not set"
                  subtitle={passwordErrorMessage(passwordMutation.error)}
                />
              )}
              {!passwordIdentity && (
                <TextInput
                  id="admin-password-login-email"
                  type="email"
                  labelText="Login email"
                  helperText="This account has no login email yet. A password needs one; it becomes the person's email."
                  invalid={Boolean(accountPasswordForm.formState.errors.loginEmail)}
                  invalidText={accountPasswordForm.formState.errors.loginEmail?.message}
                  {...accountPasswordForm.register('loginEmail', { required: 'Enter an email address.' })}
                />
              )}
              <PasswordInput
                id="admin-new-password"
                labelText="New password"
                autoComplete="new-password"
                invalid={Boolean(accountPasswordForm.formState.errors.newPassword)}
                invalidText={accountPasswordForm.formState.errors.newPassword?.message}
                {...accountPasswordForm.register('newPassword', {
                  required: 'Enter a password.',
                  validate: validatePasswordLength,
                })}
              />
              <PasswordInput
                id="admin-confirm-password"
                labelText="Confirm password"
                autoComplete="new-password"
                invalid={Boolean(accountPasswordForm.formState.errors.confirmPassword)}
                invalidText={accountPasswordForm.formState.errors.confirmPassword?.message}
                {...accountPasswordForm.register('confirmPassword', {
                  required: 'Confirm the password.',
                  validate: (value) =>
                    value === accountPasswordForm.watch('newPassword') || 'The passwords do not match.',
                })}
              />
              <p className="section-description">
                The person is signed out everywhere and pending reset links stop working. Nothing is emailed, so share
                the password through a safe channel.
              </p>
            </Stack>
          </Form>
        </ModalBody>
        <ModalFooter>
          <Button
            kind="secondary"
            onClick={() => {
              accountPasswordForm.reset();
              passwordMutation.reset();
              setPasswordModalOpen(false);
            }}
          >
            Cancel
          </Button>
          <Button type="submit" form="set-account-password-form" disabled={passwordMutation.isPending}>
            Set password
          </Button>
        </ModalFooter>
      </ComposedModal>
    </>
  );
}
