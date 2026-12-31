import { Button } from '@carbon/react';
import { ActionRow, ActionRows } from '../../app/components/ActionRows';
import { StackCard } from '../../app/components/CardList';
import { useCurrentUser } from '../auth/auth';
import { AccountIdRow } from '../users/detail/AccountTab';
import { AuthenticationDialogs } from './AuthenticationDialogs';
import { OwnDevicesCard } from './OwnDevicesCard';
import { SecondStepCard } from './SecondStepCard';
import { SignInMethodsCard } from './SignInMethodsCard';
import { useProfileAuthentication } from './useProfileAuthentication';

/** The signed-in person's ways to sign in, their second step, the kiosk PIN and the roles they have. */
export function SecurityTab() {
  const { account, person } = useCurrentUser();
  const authentication = useProfileAuthentication();
  const { kioskStaffPinSet, mayEnrollPIN, pinForm, pinMutation, removePINMutation } = authentication;
  return (
    <div className="person-page">
      <div className="person-page__main">
        <SignInMethodsCard authentication={authentication} />
        <SecondStepCard />
        <OwnDevicesCard />
      </div>
      <div className="person-page__side">
        {(mayEnrollPIN || kioskStaffPinSet) && (
          <StackCard title="At the kiosk">
            <ActionRows>
              <ActionRow
                title="Staff PIN"
                text={`${kioskStaffPinSet ? 'Set' : 'Not set'}. Opens the staff area of the entrance kiosks`}
              >
                {mayEnrollPIN && (
                  <Button
                    kind="ghost"
                    size="md"
                    onClick={() => {
                      pinMutation.reset();
                      pinForm.reset({ pin: '', confirmPIN: '' });
                      authentication.setPINModalOpen(true);
                    }}
                  >
                    {kioskStaffPinSet ? 'Change PIN' : 'Set PIN'}
                  </Button>
                )}
              </ActionRow>
            </ActionRows>
            {kioskStaffPinSet && (
              <Button
                kind="danger--ghost"
                size="md"
                className="person-page__more"
                onClick={() => {
                  removePINMutation.reset();
                  authentication.setRemovePINModalOpen(true);
                }}
              >
                Remove PIN
              </Button>
            )}
          </StackCard>
        )}
        <StackCard title="Your roles">
          {person.roles.length === 0 && <p className="person-quiet">No roles yet.</p>}
          <ActionRows label="Assigned roles">
            {person.roles.map((role) => (
              <ActionRow key={role.id} title={role.name} />
            ))}
            <AccountIdRow id={account.id} />
          </ActionRows>
        </StackCard>
      </div>
      <AuthenticationDialogs authentication={authentication} />
    </div>
  );
}
