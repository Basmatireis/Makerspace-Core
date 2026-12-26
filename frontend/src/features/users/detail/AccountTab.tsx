import { Button, CopyButton, IconButton } from '@carbon/react';
import { Close } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import type { AccountSummary, Person } from '../../../api/generated/models';
import { ActionRow, ActionRows } from '../../../app/components/ActionRows';
import { StackCard } from '../../../app/components/CardList';
import { useCurrentUser } from '../../auth/auth';
import { canManageRoleMembership, hasPermission, PermissionId } from '../../auth/permissions';
import { PersonConfirmationsCard } from '../../laborordnung/PersonConfirmationsCard';
import type { PersonDetailAccess } from './personDetailAccess';
import { SignInCard } from './SignInCard';
import { isMembershipRole, type PersonDetailActions } from './usePersonDetailActions';

type Props = {
  person: Person;
  account: AccountSummary | undefined;
  access: PersonDetailAccess;
  ctrl: PersonDetailActions;
};

/** Somebody else's account: how they sign in, their roles, and at the end what cannot be undone. */
export function AccountTab({ person, account, access, ctrl }: Props) {
  const user = useCurrentUser();
  return (
    <div className="person-page">
      <div className="person-page__main">
        <SignInCard person={person} account={account} access={access} ctrl={ctrl} />
        {hasPermission(user, PermissionId.laborordnungconfirmationsread) && (
          <PersonConfirmationsCard personId={person.id} />
        )}
      </div>
      <div className="person-page__side">
        <RolesCard person={person} access={access} ctrl={ctrl} />
        <CleanUpCard person={person} account={account} access={access} ctrl={ctrl} />
      </div>
    </div>
  );
}

function RolesCard({ person, access, ctrl }: Omit<Props, 'account'>) {
  const user = useCurrentUser();
  const roles = [...person.roles].sort((a, b) => Number(isMembershipRole(b)) - Number(isMembershipRole(a)));
  return (
    <StackCard
      title="Roles"
      action={
        access.canAssignRole && (
          <Button kind="ghost" size="md" onClick={() => ctrl.setRoleChoice('role')}>
            Add role
          </Button>
        )
      }
    >
      {roles.length === 0 && <p className="person-quiet">No roles yet.</p>}
      <ActionRows label="Assigned roles">
        {roles.map((role) => {
          const details = ctrl.rolesById.get(role.id);
          // A membership role is changed, never removed on its own.
          if (isMembershipRole(role))
            return (
              <ActionRow key={role.id} title={role.name} text="Membership">
                {access.canAssignRole && (
                  <Button kind="ghost" size="md" onClick={() => ctrl.setRoleChoice('membership')}>
                    Change membership
                  </Button>
                )}
              </ActionRow>
            );
          return (
            <ActionRow key={role.id} title={role.name}>
              {details && canManageRoleMembership(user, details) && (
                <IconButton
                  label={`Remove ${role.name} role`}
                  kind="ghost"
                  size="md"
                  align="left"
                  onClick={() => {
                    ctrl.roleMutation.reset();
                    ctrl.setRoleToRemove(role);
                  }}
                >
                  <Close />
                </IconButton>
              )}
            </ActionRow>
          );
        })}
      </ActionRows>
    </StackCard>
  );
}

function CleanUpCard({ person, account, access, ctrl }: Props) {
  if (!access.canMerge && !access.canDeleteAccount && !access.canDeletePerson && !account) return null;
  return (
    <StackCard title="Clean up">
      <ActionRows>
        {access.canMerge && (
          <ActionRow title="Duplicate" text="The same person exists twice">
            <Button as={Link} to={`/people/merge?${new URLSearchParams({ person: person.id })}`} kind="ghost" size="md">
              Merge
            </Button>
          </ActionRow>
        )}
        {access.canDeleteAccount && (
          <ActionRow title="Account" text="The person and their roles stay">
            <Button kind="danger--ghost" size="md" onClick={() => ctrl.setConfirmKind('delete-account')}>
              Delete account
            </Button>
          </ActionRow>
        )}
        {access.canDeletePerson && (
          <ActionRow title="Person" text={account ? 'Together with the account' : 'Everything about them'}>
            <Button kind="danger--ghost" size="md" onClick={() => ctrl.setConfirmKind('delete-person')}>
              Delete person
            </Button>
          </ActionRow>
        )}
        {account && <AccountIdRow id={account.id} />}
      </ActionRows>
    </StackCard>
  );
}

export function AccountIdRow({ id }: { id: string }) {
  return (
    <ActionRow title="Account ID" text="For support">
      <CopyButton
        iconDescription="Copy account ID"
        feedback="Account ID copied"
        align="left"
        onClick={() => void navigator.clipboard.writeText(id)}
      />
    </ActionRow>
  );
}
