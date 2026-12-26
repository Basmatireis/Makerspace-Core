import { Button, InlineNotification, OverflowMenu, OverflowMenuItem, Toggle } from '@carbon/react';
import { Link } from 'react-router-dom';
import { apiErrorCode } from '../../api/http-client';
import { ActionRow, ActionRows } from '../../app/components/ActionRows';
import { WarningNote } from '../../app/components/WarningNote';
import { StackCard } from '../../app/components/CardList';
import { useCurrentUser } from '../auth/auth';
import type { ProfileAuthentication } from './useProfileAuthentication';

/** The signed-in person's ways to sign in. Every line says how it stands and has at most one button. */
export function SignInMethodsCard({ authentication }: { authentication: ProfileAuthentication }) {
  const currentUser = useCurrentUser();
  const {
    setPasswordModalOpen,
    setRemovePasswordModalOpen,
    oidcActionButtons,
    oidcUnlinkLauncher,
    setOIDCIdentityToUnlink,
    setOIDCProviderToLink,
    passwordForm,
    removePasswordForm,
    oidcLinkForm,
    oidcProviders,
    passwordMutation,
    removePasswordMutation,
    pinMutation,
    emailCodeMutation,
    emailVerificationMutation,
    linkOIDCMutation,
    reauthenticateOIDCMutation,
    unlinkOIDCMutation,
    mayRemovePassword,
    mayLinkOIDC,
    mayManageEmailCode,
    mayUnlinkOIDC,
    passwordIdentity,
    oidcIdentities,
    hasUsableAuthenticationMethod,
    freshEnoughForMethods,
  } = authentication;

  const { account } = currentUser;
  const passwordText =
    account.passwordStatus === 'reset_required'
      ? 'Must be set again'
      : passwordIdentity?.disabledAt
        ? 'Turned off'
        : passwordIdentity?.usable
          ? 'Set'
          : 'Not set';
  const providers = oidcProviders.data?.items ?? [];

  return (
    <StackCard title="How you sign in">
      {!freshEnoughForMethods && (
        <InlineNotification
          kind="info"
          lowContrast
          hideCloseButton
          title="Please sign in again first"
          subtitle="Changing how you sign in needs a recent sign-in with your password or a connected account."
        />
      )}
      {passwordMutation.isSuccess && (
        <InlineNotification
          kind="success"
          lowContrast
          hideCloseButton
          title="Password changed"
          subtitle="Your other sessions have been signed out."
        />
      )}
      {pinMutation.isSuccess && (
        <InlineNotification
          kind="success"
          lowContrast
          hideCloseButton
          title="Staff PIN set"
          subtitle="It opens the staff area of the entrance kiosks."
        />
      )}
      {emailVerificationMutation.isSuccess && (
        <InlineNotification
          kind="success"
          lowContrast
          hideCloseButton
          title="Verification code sent"
          subtitle="Check your login email and enter the code on the verification page."
        />
      )}
      {emailVerificationMutation.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Verification email not sent"
          subtitle="Email delivery may be unavailable. Try again later."
        />
      )}
      {emailCodeMutation.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Email code setting not changed"
          subtitle={
            apiErrorCode(emailCodeMutation.error) === 'fresh_authentication_required'
              ? 'Sign in again with your password or a connected account, then try again.'
              : apiErrorCode(emailCodeMutation.error) === 'login_email_required'
                ? 'Your account needs a login email first.'
                : 'Try again in a moment.'
          }
        />
      )}
      {reauthenticateOIDCMutation.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Signing in again failed"
          subtitle="Use a provider that is connected to your account."
        />
      )}
      {unlinkOIDCMutation.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Not disconnected"
          subtitle="Sign in again, then try once more."
        />
      )}
      {!hasUsableAuthenticationMethod && !account.emailCodeEnabled && (
        <WarningNote>No way to sign in is set up</WarningNote>
      )}
      <ActionRows label="How you sign in">
        <ActionRow title="Password" text={passwordText}>
          {passwordIdentity && (
            <Button
              kind="ghost"
              size="md"
              onClick={() => {
                passwordMutation.reset();
                passwordForm.reset();
                setPasswordModalOpen(true);
              }}
            >
              Change password
            </Button>
          )}
          {passwordIdentity && mayRemovePassword && (
            <OverflowMenu iconDescription="More for the password" size="md" flipped>
              <OverflowMenuItem
                isDelete
                itemText="Remove password"
                onClick={() => {
                  removePasswordMutation.reset();
                  removePasswordForm.reset();
                  setRemovePasswordModalOpen(true);
                }}
              />
            </OverflowMenu>
          )}
        </ActionRow>
        {passwordIdentity && !passwordIdentity.verifiedAt && (
          <ActionRow title="Email" text={`${passwordIdentity.displayIdentifier ?? 'Your address'}, not verified yet`}>
            <Button
              as={Link}
              kind="ghost"
              size="md"
              to={`/verify-email?email=${encodeURIComponent(passwordIdentity.displayIdentifier ?? '')}`}
            >
              Enter code
            </Button>
            <Button
              kind="ghost"
              size="md"
              disabled={emailVerificationMutation.isPending}
              onClick={() => emailVerificationMutation.mutate()}
            >
              {emailVerificationMutation.isPending ? 'Sending…' : 'Send code'}
            </Button>
          </ActionRow>
        )}
        {(mayManageEmailCode || account.emailCodeEnabled) && (
          <ActionRow
            title="Code by email"
            text={account.loginEmail ? `A six-digit code to ${account.loginEmail}` : 'Needs a login email'}
          >
            {mayManageEmailCode ? (
              <Toggle
                id="own-email-code"
                size="sm"
                hideLabel
                aria-label="Code by email"
                labelA="Off"
                labelB="On"
                toggled={account.emailCodeEnabled}
                disabled={
                  emailCodeMutation.isPending ||
                  !freshEnoughForMethods ||
                  (!account.emailCodeEnabled && !account.loginEmail)
                }
                onToggle={(enabled) => emailCodeMutation.mutate(enabled)}
              />
            ) : (
              'On'
            )}
          </ActionRow>
        )}
        {oidcIdentities.map((identity) => {
          const name = identity.displayIdentifier ?? 'Single sign-on';
          return (
            <ActionRow
              key={identity.id}
              title={name}
              text={identity.disabledAt ? 'Turned off' : identity.usable ? 'Connected' : 'Provider unavailable'}
            >
              {((identity.providerSlug && identity.usable) || mayUnlinkOIDC) && (
                <OverflowMenu
                  ref={(node) => {
                    if (node) oidcActionButtons.current.set(identity.id, node);
                    else oidcActionButtons.current.delete(identity.id);
                  }}
                  iconDescription={`More for ${name}`}
                  size="md"
                  flipped
                >
                  {identity.providerSlug && identity.usable && (
                    <OverflowMenuItem
                      itemText="Sign in again"
                      onClick={() => reauthenticateOIDCMutation.mutate(identity.providerSlug!)}
                    />
                  )}
                  {mayUnlinkOIDC && (
                    <OverflowMenuItem
                      isDelete
                      hasDivider={Boolean(identity.providerSlug && identity.usable)}
                      itemText="Disconnect"
                      onClick={() => {
                        oidcUnlinkLauncher.current = oidcActionButtons.current.get(identity.id) ?? null;
                        unlinkOIDCMutation.reset();
                        setOIDCIdentityToUnlink(identity);
                      }}
                    />
                  )}
                </OverflowMenu>
              )}
            </ActionRow>
          );
        })}
        {mayLinkOIDC &&
          providers
            .filter((provider) => !oidcIdentities.some((identity) => identity.providerSlug === provider.slug))
            .map((provider) => (
              <ActionRow key={provider.slug} title={provider.displayName} text="Not connected">
                <Button
                  kind="ghost"
                  size="md"
                  aria-label={`Connect ${provider.displayName}`}
                  onClick={() => {
                    oidcLinkForm.reset();
                    linkOIDCMutation.reset();
                    setOIDCProviderToLink(provider);
                  }}
                >
                  Connect
                </Button>
              </ActionRow>
            ))}
      </ActionRows>
    </StackCard>
  );
}
