import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useCurrentUser } from '../auth/auth';
import { hasPermission } from '../auth/permissions';
import { addressLine, namedPerson, type NamedPerson } from './personAddress';
import { PersonPhoto } from './PersonPhoto';
import { personOptions } from './queries';
import './person-line.scss';

/** Photo, name and e-mail address of one person: wherever something is done to them and the wrong one would hurt. */
export function PersonLine({
  person,
  personId,
  detail,
}: {
  person: NamedPerson;
  personId: string;
  detail?: ReactNode;
}) {
  const address = addressLine(person);
  return (
    <div className="person-line">
      <PersonPhoto person={person} personId={personId} />
      <div className="person-line__text">
        <span>{person.displayName}</span>
        {address && <span className="person-line__detail">{address}</span>}
        {detail && <span className="person-line__detail">{detail}</span>}
      </div>
    </div>
  );
}

/** The same where only the name is at hand; what the caller may not read stays away. */
export function PersonLineById({ personId, name }: { personId: string; name: string }) {
  const mayRead = hasPermission(useCurrentUser(), 'people.read.all');
  const person = useQuery({ ...personOptions(personId), enabled: mayRead });
  return <PersonLine person={person.data ? namedPerson(person.data) : { displayName: name }} personId={personId} />;
}
