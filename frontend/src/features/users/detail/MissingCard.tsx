import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Button } from '@carbon/react';
import { WarningAltFilled } from '@carbon/icons-react';
import type { AccountSummary, LaborordnungStatus, Person, SupervisorRow } from '../../../api/generated/models';
import { ActionRow, ActionRows } from '../../../app/components/ActionRows';
import { StackCard } from '../../../app/components/CardList';
import { useCurrentUser } from '../../auth/auth';
import { hasPermission, PermissionId } from '../../auth/permissions';
import { useRoomAccess } from '../useRoomAccess';
import type { PersonDetailAccess } from './personDetailAccess';

// Pulls in the PDF viewer, so it loads only when somebody opens it.
const LabRulesConfirmModal = lazy(() => import('../../laborordnung/confirm/LabRulesConfirmModal'));

type Props = {
  person: Person;
  own: boolean;
  access: PersonDetailAccess;
  account?: AccountSummary;
  labRules?: LaborordnungStatus;
  staffing?: SupervisorRow | null;
  onAddPicture: () => void;
  onInvite?: () => void;
  onSetEmail?: () => void;
};

/** What is missing for this person, each with the one button that settles it. Nothing missing: no card. */
export function MissingCard({
  person,
  own,
  access,
  account,
  labRules,
  staffing,
  onAddPicture,
  onInvite,
  onSetEmail,
}: Props) {
  const user = useCurrentUser();
  const record = useRoomAccess();
  const [reading, setReading] = useState(false);
  const rows: ReactNode[] = [];
  const add = (key: string, title: string, text: string, button?: ReactNode) =>
    rows.push(
      <ActionRow
        key={key}
        icon={<WarningAltFilled className="warning-icon" aria-hidden="true" />}
        title={title}
        text={text}
      >
        {button}
      </ActionRow>,
    );

  if (!own && staffing?.roomAccess.todo === 'give')
    add(
      'access',
      'Room access earned, not given yet',
      'Everything needed for it is fulfilled',
      hasPermission(user, PermissionId.open_daysmanage) && (
        <Button
          size="md"
          kind="tertiary"
          disabled={record.isPending}
          onClick={() => record.mutate({ rows: [staffing], hasAccess: true })}
        >
          Mark as given
        </Button>
      ),
    );
  if (!own && account && access.missingLoginEmail)
    add(
      'email',
      'This account has no login email',
      'With one, there is a single email for sign-in and contact',
      access.canEditLoginEmail && (
        <Button size="md" kind="tertiary" onClick={onSetEmail}>
          Set login email
        </Button>
      ),
    );
  else if (!own && account && !access.hasUsableAuthenticationMethod && !account.emailCodeEnabled)
    add(
      'sign-in',
      'Cannot sign in yet',
      account.provisioningSource === 'invitation' ? 'The invitation was not used' : 'No password is set',
      access.canInvite && (
        <Button size="md" kind="tertiary" onClick={onInvite}>
          {account.provisioningSource === 'invitation' ? 'Send again' : 'Send invitation'}
        </Button>
      ),
    );
  if (person.profileImageRequired && !person.profileImage)
    add(
      'picture',
      'Picture missing',
      own ? 'One of your roles needs it' : 'One of their roles needs it',
      access.canUpdateProfileImage && (
        <Button size="md" kind="tertiary" onClick={onAddPicture}>
          Add picture
        </Button>
      ),
    );
  if (labRules?.actionRequired)
    add(
      'lab-rules',
      'Lab Rules not confirmed',
      labRules.latestConfirmedVersion
        ? `Only the older revision ${labRules.latestConfirmedVersion.humanRevision} is confirmed`
        : own
          ? 'Please read them once'
          : 'They can do it at the kiosk or in the app',
      own && (
        <Button size="md" kind="tertiary" onClick={() => setReading(true)}>
          Read and confirm
        </Button>
      ),
    );

  if (rows.length === 0) return null;
  return (
    <StackCard title="Missing">
      <ActionRows>{rows}</ActionRows>
      {reading && labRules && (
        <Suspense fallback={null}>
          <LabRulesConfirmModal status={labRules} onLater={() => setReading(false)} />
        </Suspense>
      )}
    </StackCard>
  );
}
