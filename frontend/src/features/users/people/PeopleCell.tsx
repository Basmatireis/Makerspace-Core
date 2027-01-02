import { Link as CarbonLink, Tag } from '@carbon/react';
import type { Person } from '../../../api/generated/models';
import { PersonAvatar } from '../PersonAvatar';
import { fullName } from './peopleList';

/** Content of one People table cell. */
export function PeopleCell({
  column,
  person,
  showStatus,
  supervisorRoleIds,
  onOpenPerson,
}: {
  column: string;
  person: Person | undefined;
  showStatus: boolean;
  supervisorRoleIds: ReadonlySet<string>;
  onOpenPerson: (personId: string) => void;
}) {
  if (!person) return null;
  if (column === 'avatar') {
    return (
      <PersonAvatar
        personId={person.id}
        name={fullName(person)}
        profileImage={person.profileImage}
        size="sm"
        decorative
      />
    );
  }
  if (column === 'name') {
    return (
      <div className="people-table__lines">
        <CarbonLink
          href={`/people/${person.id}`}
          onClick={(event) => {
            event.preventDefault();
            onOpenPerson(person.id);
          }}
        >
          {fullName(person)}
        </CarbonLink>
        {showStatus && <AccountStatusText account={person.account} />}
      </div>
    );
  }
  if (column === 'contact') {
    const [main, second] = [person.phone, person.email].filter(Boolean);
    return (
      <div className="people-table__lines">
        <span>{main ?? 'Not provided'}</span>
        {second && <small>{second}</small>}
      </div>
    );
  }
  if (person.roles.length === 0) return '—';
  return (
    <div className="people-table__roles" aria-label={`Roles for ${fullName(person)}`}>
      {person.roles.map((role) => {
        const isSupervisorRole = supervisorRoleIds.has(role.id);
        return (
          <Tag
            key={role.id}
            type={isSupervisorRole ? 'blue' : 'gray'}
            title={isSupervisorRole ? `${role.name} is a supervisor role` : role.name}
            aria-label={isSupervisorRole ? `${role.name}, supervisor role` : role.name}
          >
            {role.name}
          </Tag>
        );
      })}
    </div>
  );
}

function AccountStatusText({ account }: { account: Person['account'] }) {
  if (account === undefined) return <small>Restricted</small>;
  if (account === null) return <small>No account</small>;
  return account.status === 'enabled' ? (
    <small className="people-table__status--active">Active</small>
  ) : (
    <small className="people-table__status--inactive">Inactive</small>
  );
}
