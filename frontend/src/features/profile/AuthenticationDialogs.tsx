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
} from '@carbon/react';
import { apiErrorCode } from '../../api/http-client';
import { DestructiveActionDialog, DestructiveFateNote } from '../../app/DestructiveActionDialog';
import { validatePasswordLength } from '../auth/password-validation';
import type { ProfileAuthentication } from './useProfileAuthentication';

export function AuthenticationDialogs({ authentication }: { authentication: ProfileAuthentication }) {
  const {
    passwordModalOpen,
    removePasswordModalOpen,
    pinModalOpen,
    removePINModalOpen,
    setRemovePINModalOpen,
    oidcUnlinkLauncher,
    oidcIdentityToUnlink,
    setOIDCIdentityToUnlink,
    oidcProviderToLink,
    passwordForm,
    removePasswordForm,
    pinForm,
    oidcLinkForm,
    passwordMutation,
    removePasswordMutation,
    pinMutation,
    removePINMutation,
    linkOIDCMutation,
    unlinkOIDCMutation,
    kioskStaffPinSet,
    passwordIdentity,
    freshEnoughForMethods,
    submitPassword,
    submitPIN,
    submitRemovePassword,
    submitOIDCLink,
    closePasswordModal,
    closeRemovePasswordModal,
    closePINModal,
    closeOIDCLinkModal,
    requestCloseRemovePassword,
    requestCloseRemovePIN,
  } = authentication;

  return (
    <>
      <ComposedModal aria-label="Change password" open={passwordModalOpen} onClose={closePasswordModal}>
        <ModalHeader title="Change password" label={passwordIdentity?.displayIdentifier ?? undefined} />
        <ModalBody>
          <Form id="change-own-password-form" onSubmit={(event) => void submitPassword(event)}>
            <Stack gap={5}>
              <p>Changing your password signs out your other sessions.</p>
              {passwordMutation.isError && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  hideCloseButton
                  title="Password not changed"
                  subtitle="Check your current password and try again."
                />
              )}
              <PasswordInput
                id="profile-current-password"
                autoComplete="current-password"
                labelText="Current password"
                invalid={Boolean(passwordForm.formState.errors.currentPassword)}
                invalidText={passwordForm.formState.errors.currentPassword?.message}
                {...passwordForm.register('currentPassword', { required: 'Enter your current password.' })}
              />
              <PasswordInput
                id="profile-new-password"
                autoComplete="new-password"
                labelText="New password"
                helperText="Use at least 12 characters."
                invalid={Boolean(passwordForm.formState.errors.newPassword)}
                invalidText={passwordForm.formState.errors.newPassword?.message}
                {...passwordForm.register('newPassword', {
                  required: 'Enter a new password.',
                  validate: validatePasswordLength,
                })}
              />
              <PasswordInput
                id="profile-confirm-password"
                autoComplete="new-password"
                labelText="Confirm new password"
                invalid={Boolean(passwordForm.formState.errors.confirmPassword)}
                invalidText={passwordForm.formState.errors.confirmPassword?.message}
                {...passwordForm.register('confirmPassword', {
                  required: 'Confirm the new password.',
                  validate: (value) => value === passwordForm.watch('newPassword') || 'The passwords do not match.',
                })}
              />
            </Stack>
          </Form>
        </ModalBody>
        <ModalFooter>
          <Button kind="secondary" onClick={closePasswordModal}>
            Cancel
          </Button>
          <Button type="submit" form="change-own-password-form" disabled={passwordMutation.isPending}>
            {passwordMutation.isPending ? 'Changing…' : 'Change password'}
          </Button>
        </ModalFooter>
      </ComposedModal>

      <ComposedModal
        aria-label="Remove password"
        open={removePasswordModalOpen}
        danger
        selectorPrimaryFocus=".cds--btn--secondary"
        preventCloseOnClickOutside
        onClose={requestCloseRemovePassword}
      >
        <ModalHeader title="Remove your password?" />
        <ModalBody>
          <Form id="remove-own-password-form" onSubmit={(event) => void submitRemovePassword(event)}>
            <Stack gap={5}>
              <p>
                You will be signed out. Your account remains active, but you will need another authentication method to
                sign in again.
              </p>
              <DestructiveFateNote fate="permanent" />
              {removePasswordMutation.isError && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  hideCloseButton
                  title="Password not removed"
                  subtitle="Check your current password and try again."
                />
              )}
              <PasswordInput
                id="remove-password-current-password"
                autoComplete="current-password"
                labelText="Current password"
                invalid={Boolean(removePasswordForm.formState.errors.currentPassword)}
                invalidText={removePasswordForm.formState.errors.currentPassword?.message}
                {...removePasswordForm.register('currentPassword', { required: 'Enter your current password.' })}
              />
            </Stack>
          </Form>
        </ModalBody>
        <ModalFooter>
          <Button kind="secondary" disabled={removePasswordMutation.isPending} onClick={closeRemovePasswordModal}>
            Cancel
          </Button>
          <Button
            kind="danger"
            type="submit"
            form="remove-own-password-form"
            disabled={removePasswordMutation.isPending}
          >
            {removePasswordMutation.isPending ? 'Removing…' : 'Remove password'}
          </Button>
        </ModalFooter>
      </ComposedModal>

      <ComposedModal
        aria-label={kioskStaffPinSet ? 'Change staff PIN' : 'Set staff PIN'}
        open={pinModalOpen}
        onClose={closePINModal}
      >
        <ModalHeader title={kioskStaffPinSet ? 'Change staff PIN' : 'Set staff PIN'} />
        <ModalBody>
          <Form id="set-own-pin-form" onSubmit={(event) => void submitPIN(event)}>
            <Stack gap={5}>
              <p>
                Enter this PIN on an entrance kiosk to open its staff area. It only shows that you may open it and does
                not sign you in.
              </p>
              {pinMutation.isError && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  hideCloseButton
                  title="Staff PIN not saved"
                  subtitle={
                    apiErrorCode(pinMutation.error) === 'fresh_authentication_required'
                      ? 'Sign in again with your password and try once more.'
                      : apiErrorCode(pinMutation.error) === 'kiosk_staff_privilege_subset'
                        ? 'Your roles do not include every permission of the kiosk staff area.'
                        : pinMutation.error.message
                  }
                />
              )}
              <PasswordInput
                id="profile-pin"
                labelText="Staff PIN"
                autoComplete="new-password"
                inputMode="numeric"
                helperText="Use 6 to 12 digits."
                invalid={Boolean(pinForm.formState.errors.pin)}
                invalidText={pinForm.formState.errors.pin?.message}
                {...pinForm.register('pin', {
                  required: 'Enter a PIN.',
                  pattern: { value: /^[0-9]{6,12}$/, message: 'Use 6 to 12 digits.' },
                })}
              />
              <PasswordInput
                id="profile-pin-confirm"
                labelText="Confirm staff PIN"
                autoComplete="new-password"
                inputMode="numeric"
                invalid={Boolean(pinForm.formState.errors.confirmPIN)}
                invalidText={pinForm.formState.errors.confirmPIN?.message}
                {...pinForm.register('confirmPIN', {
                  required: 'Confirm the PIN.',
                  validate: (value) => value === pinForm.watch('pin') || 'The PINs do not match.',
                })}
              />
            </Stack>
          </Form>
        </ModalBody>
        <ModalFooter>
          <Button kind="secondary" onClick={closePINModal}>
            Cancel
          </Button>
          <Button type="submit" form="set-own-pin-form" disabled={!freshEnoughForMethods || pinMutation.isPending}>
            {pinMutation.isPending ? 'Saving…' : 'Save staff PIN'}
          </Button>
        </ModalFooter>
      </ComposedModal>

      <ComposedModal
        aria-label="Remove staff PIN"
        open={removePINModalOpen}
        danger
        selectorPrimaryFocus=".cds--btn--secondary"
        preventCloseOnClickOutside
        onClose={requestCloseRemovePIN}
      >
        <ModalHeader title="Remove your staff PIN?" />
        <ModalBody>
          <Stack gap={5}>
            <p>Your PIN no longer opens the staff area of the entrance kiosks. You can set a new one at any time.</p>
            {removePINMutation.isError && (
              <InlineNotification
                kind="error"
                lowContrast
                hideCloseButton
                title="Staff PIN not removed"
                subtitle={removePINMutation.error.message}
              />
            )}
          </Stack>
        </ModalBody>
        <ModalFooter>
          <Button kind="secondary" disabled={removePINMutation.isPending} onClick={() => setRemovePINModalOpen(false)}>
            Cancel
          </Button>
          <Button kind="danger" disabled={removePINMutation.isPending} onClick={() => removePINMutation.mutate()}>
            {removePINMutation.isPending ? 'Removing…' : 'Remove staff PIN'}
          </Button>
        </ModalFooter>
      </ComposedModal>

      <DestructiveActionDialog
        open={Boolean(oidcIdentityToUnlink)}
        title={`Disconnect ${oidcIdentityToUnlink?.displayIdentifier ?? 'this account'}?`}
        launcherButtonRef={oidcUnlinkLauncher}
        fate="none"
        confirmLabel="Disconnect"
        pending={unlinkOIDCMutation.isPending}
        error={unlinkOIDCMutation.isError ? 'Sign in again, then try once more.' : undefined}
        onClose={() => {
          setOIDCIdentityToUnlink(null);
          unlinkOIDCMutation.reset();
        }}
        onConfirm={() => oidcIdentityToUnlink && unlinkOIDCMutation.mutate(oidcIdentityToUnlink.id)}
      >
        <p>
          {oidcIdentityToUnlink?.displayIdentifier ?? 'This external identity'} will no longer be usable to sign in.
          Your account and other authentication methods remain unchanged.
        </p>
      </DestructiveActionDialog>

      <ComposedModal
        aria-label={oidcProviderToLink ? `Connect ${oidcProviderToLink.displayName}` : 'Connect an account'}
        open={Boolean(oidcProviderToLink)}
        onClose={closeOIDCLinkModal}
      >
        <ModalHeader title={oidcProviderToLink ? `Connect ${oidcProviderToLink.displayName}` : 'Connect an account'} />
        <ModalBody>
          <Form id="link-oidc-provider-form" onSubmit={(event) => void submitOIDCLink(event)}>
            <Stack gap={5}>
              <p>Linking is available for five minutes after recent password or OIDC authentication.</p>
              {passwordIdentity && (
                <PasswordInput
                  id="oidc-link-password"
                  labelText="Current password (optional)"
                  helperText="Leave blank after recent authentication."
                  autoComplete="current-password"
                  {...oidcLinkForm.register('currentPassword')}
                />
              )}
              {linkOIDCMutation.isError && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  hideCloseButton
                  title="Not connected"
                  subtitle={linkOIDCMutation.error?.message ?? 'Sign in again, then try once more.'}
                />
              )}
            </Stack>
          </Form>
        </ModalBody>
        <ModalFooter>
          <Button kind="secondary" onClick={closeOIDCLinkModal}>
            Cancel
          </Button>
          <Button type="submit" form="link-oidc-provider-form" disabled={linkOIDCMutation.isPending}>
            Connect
          </Button>
        </ModalFooter>
      </ComposedModal>
    </>
  );
}
