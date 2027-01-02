import { Button, OverflowMenu, OverflowMenuItem, Toggle } from '@carbon/react';
import type { AccountSummary, Person } from '../../../api/generated/models';
import { ActionRow, ActionRows } from '../../../app/components/ActionRows';
import { WarningNote } from '../../../app/components/WarningNote';
import { StackCard } from '../../../app/components/CardList';
import { formatDate } from '../../../app/dateTime';
import type { PersonDetailAccess } from './personDetailAccess';
import { SecondStepRow } from './SecondStepRow';
import type { PersonDetailActions } from './usePersonDetailActions';

const provisioningText: Record<AccountSummary['provisioningSource'], string> = {
  local: 'Created by the team',
  invitation: 'Invited by the team',
  oidc_jit: 'Created with single sign-on',
  scim: 'Created by the directory',
  visitor: 'Registered as a visitor',
};

function accountText(account: AccountSummary): string {
  const since = account.firstAuthenticatedAt
    ? `First sign-in ${formatDate(account.firstAuthenticatedAt)}`
    : 'Never signed in';
  const text = `${provisioningText[account.provisioningSource]}. ${since}`;
  return account.status === 'enabled' ? text : `Blocked, cannot sign in. ${text}`;
}

function passwordText(account: AccountSummary, access: PersonDetailAccess): string {
  const { passwordIdentity } = access;
  if (account.passwordStatus === 'reset_required') return 'Must be set again';
  if (passwordIdentity?.disabledAt) return 'Turned off';
  return passwordIdentity?.usable ? 'Set' : 'Not set';
}

/** How somebody else signs in. Every line says how it stands; what is rare or removes something sits in its menu. */
export function SignInCard({
  person,
  account,
  access,
  ctrl,
}: {
  person: Person;
  account: AccountSummary | undefined;
  access: PersonDetailAccess;
  ctrl: PersonDetailActions;
}) {
  if (!access.canReadAccounts || person.account === undefined)
    return (
      <StackCard title="Sign-in">
        <p className="person-quiet">Your permissions do not include account details.</p>
      </StackCard>
    );
  if (!account)
    return (
      <StackCard title="Sign-in">
        <ActionRows>
          <ActionRow title="Account" text="None, so they cannot sign in">
            {access.canCreateAccount && (
              <Button size="md" kind="ghost" onClick={() => ctrl.setCreateAccountOpen(true)}>
                Create account
              </Button>
            )}
          </ActionRow>
        </ActionRows>
      </StackCard>
    );
  const { passwordIdentity, oidcIdentities } = access;
  const blocked = account.status === 'disabled';
  const canSignIn = access.hasUsableAuthenticationMethod || account.emailCodeEnabled;
  return (
    <StackCard title="Sign-in">
      {!canSignIn && <WarningNote>No way to sign in is set up</WarningNote>}
      <ActionRows label="Sign-in">
        <ActionRow title="Account" text={accountText(account)}>
          {blocked
            ? access.canEnableAccount && (
                <Button
                  size="md"
                  kind="ghost"
                  disabled={ctrl.enableMutation.isPending}
                  onClick={() => ctrl.enableMutation.mutate()}
                >
                  Unblock
                </Button>
              )
            : access.canDisableAccount && (
                <Button size="md" kind="ghost" onClick={() => ctrl.setConfirmKind('disable-account')}>
                  Block
                </Button>
              )}
        </ActionRow>
        <ActionRow title="Email" text={account.loginEmail ?? 'Not set'}>
          {access.canEditLoginEmail && (
            <Button size="md" kind="ghost" onClick={() => ctrl.setLoginEmailModalOpen(true)}>
              {passwordIdentity ? 'Change email' : 'Set login email'}
            </Button>
          )}
        </ActionRow>
        <ActionRow title="Password" text={passwordText(account, access)}>
          {access.canIssuePasswordReset && (
            <Button size="md" kind="ghost" onClick={() => ctrl.setConfirmKind('reset-password')}>
              Send reset code
            </Button>
          )}
          {access.canInvite && (
            <Button size="md" kind="ghost" onClick={() => ctrl.setConfirmKind('invite')}>
              Send invitation
            </Button>
          )}
          {(access.canSetPassword || access.canRemovePasswordIdentity) && (
            <OverflowMenu size="md" flipped iconDescription="More for the password">
              {access.canSetPassword && (
                <OverflowMenuItem itemText="Set password" onClick={() => ctrl.setPasswordModalOpen(true)} />
              )}
              {access.canRemovePasswordIdentity && (
                <OverflowMenuItem
                  isDelete
                  hasDivider={access.canSetPassword}
                  itemText="Remove password"
                  onClick={() => {
                    ctrl.setAuthIdentityToRemove(passwordIdentity ?? null);
                    ctrl.setConfirmKind('remove-auth-method');
                  }}
                />
              )}
            </OverflowMenu>
          )}
        </ActionRow>
        <ActionRow title="Code by email" text={emailCodeText(account)}>
          {access.canManageEmailCode && (
            <>
              {account.emailCodeEnabled && (
                <Button
                  size="md"
                  kind="ghost"
                  disabled={ctrl.sendEmailCodeMutation.isPending}
                  onClick={() => ctrl.sendEmailCodeMutation.mutate()}
                >
                  Send sign-in code
                </Button>
              )}
              <Toggle
                id="account-email-code"
                size="sm"
                hideLabel
                aria-label="Code by email"
                labelA="Off"
                labelB="On"
                toggled={account.emailCodeEnabled}
                disabled={ctrl.emailCodeMutation.isPending}
                onToggle={(enabled) => ctrl.emailCodeMutation.mutate(enabled)}
              />
            </>
          )}
        </ActionRow>
        {oidcIdentities.length === 0 && <ActionRow title="Single sign-on" text="Not connected" />}
        {oidcIdentities.map((identity) => (
          <ActionRow
            key={identity.id}
            title={identity.displayIdentifier ?? 'Single sign-on'}
            text={identity.disabledAt ? 'Turned off' : identity.usable ? 'Connected' : 'Provider unavailable'}
          >
            {access.canRemoveOIDCIdentity && (
              <Button
                size="md"
                kind="ghost"
                aria-label={`Disconnect ${identity.displayIdentifier ?? 'single sign-on'}`}
                onClick={() => {
                  ctrl.setAuthIdentityToRemove(identity);
                  ctrl.setConfirmKind('remove-auth-method');
                }}
              >
                Disconnect
              </Button>
            )}
          </ActionRow>
        ))}
        <SecondStepRow account={account} canReset={access.canResetSecondFactors} />
      </ActionRows>
    </StackCard>
  );
}

function emailCodeText(account: AccountSummary): string {
  if (!account.loginEmail) return 'Needs a login email';
  return account.emailCodeEnabled ? 'On' : 'Off';
}
