import type { UseQueryResult } from '@tanstack/react-query';
import { InlineNotification } from '@carbon/react';
import type { AccountSummary, LaborordnungStatus, Person, PersonMakerspaceStatus } from '../../../api/generated/models';
import { ActionRow, ActionRows } from '../../../app/components/ActionRows';
import { StackCard } from '../../../app/components/CardList';
import { useCurrentUser } from '../../auth/auth';
import { hasPermission, PermissionId } from '../../auth/permissions';
import { canReadTrainingRecords } from '../../trainings/queries';
import { TrainingsCard } from '../../trainings/TrainingsCard';
import { DetailsCard } from './DetailsCard';
import { LatestJobsCard } from './LatestJobsCard';
import { MissingCard } from './MissingCard';
import type { PersonDetailAccess } from './personDetailAccess';
import { OpenDaysCard, RoomAccessCard } from './StaffingCards';

type Props = {
  person: Person;
  /** The signed-in person's own profile. */
  own: boolean;
  access: PersonDetailAccess;
  account?: AccountSummary;
  hasAccount: boolean;
  labRules?: LaborordnungStatus;
  status: UseQueryResult<PersonMakerspaceStatus>;
  onAddPicture: () => void;
  onInvite?: () => void;
  onChangeEmail?: () => void;
};

/** Everything about a person at a glance. The own profile and the page of somebody else share it. */
export function PersonOverview({
  person,
  own,
  access,
  account,
  hasAccount,
  labRules,
  status,
  onAddPicture,
  onInvite,
  onChangeEmail,
}: Props) {
  const user = useCurrentUser();
  const facts = status.data;
  const staffing = facts?.staffing;
  const isStaff = Boolean(staffing && staffing.membership !== 'visitor');
  // One's own card also carries the calendar subscription, which event helpers use too.
  const mayTakePart =
    own && (hasPermission(user, PermissionId.open_daysread) || hasPermission(user, PermissionId.eventsread));
  const showOpenDays = isStaff || mayTakePart || Boolean(facts?.upcomingOpenDayAssignments?.length);
  return (
    <div className="person-page">
      <div className="person-page__main">
        {status.isError && (
          <InlineNotification
            kind="warning"
            lowContrast
            hideCloseButton
            title="Open days and room access unavailable"
            subtitle="Everything else on this page is up to date. Reload to try again."
          />
        )}
        <MissingCard
          person={person}
          own={own}
          access={access}
          account={account}
          labRules={labRules}
          staffing={staffing}
          onAddPicture={onAddPicture}
          onInvite={onInvite}
          onSetEmail={onChangeEmail}
        />
        {facts && (staffing || showOpenDays) && (
          <div className="person-page__pair">
            {showOpenDays && <OpenDaysCard personId={person.id} status={facts} own={own} />}
            {staffing && <RoomAccessCard row={staffing} own={own} />}
          </div>
        )}
        <div className="person-page__pair">
          {canReadTrainingRecords(user, person.id) && <TrainingsCard person={person} own={own} />}
          {!own && hasPermission(user, PermissionId.machine_jobsread) && <LatestJobsCard personId={person.id} />}
        </div>
      </div>
      <div className="person-page__side">
        <DetailsCard
          key={detailsKey(person)}
          person={person}
          own={own}
          hasAccount={hasAccount}
          access={access}
          onChangeEmail={onChangeEmail}
        />
        {facts && <BelongsCard status={facts} own={own} />}
      </div>
    </div>
  );
}

/** The fields start again when a saved value changes, but not when only the picture or a role did. */
const detailsKey = (person: Person) =>
  JSON.stringify([
    person.firstName,
    person.lastName,
    person.email,
    person.phone,
    person.matriculationNumber,
    person.memberSince,
  ]);

function BelongsCard({ status, own }: { status: PersonMakerspaceStatus; own: boolean }) {
  const groups = status.workingGroups ?? [];
  const organizations = status.organizations ?? [];
  if (groups.length + organizations.length === 0) return null;
  return (
    <StackCard title={own ? 'You belong to' : 'Belongs to'}>
      <ActionRows>
        {groups.map((name) => (
          <ActionRow key={`group-${name}`} title={name}>
            <span className="person-quiet">Working group</span>
          </ActionRow>
        ))}
        {organizations.map((name) => (
          <ActionRow key={`organization-${name}`} title={name}>
            <span className="person-quiet">Organization</span>
          </ActionRow>
        ))}
      </ActionRows>
    </StackCard>
  );
}
