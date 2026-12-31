import { UserAvatarFilled } from '@carbon/icons-react';
import { addressLine, type PersonIdentity } from './personAddress';

/** The picture beside a name. Without one a neutral figure: initials would not tell two equal names apart. */
export function PersonPhoto({ person }: { person: PersonIdentity }) {
  return person.profileImageUrl ? (
    <img className="person-avatar person-avatar--sm" src={person.profileImageUrl} alt="" />
  ) : (
    <UserAvatarFilled size={32} className="person-no-photo" aria-hidden="true" />
  );
}

/** For lists: the address only where the name alone does not say who is meant. */
export function SharedNameAddress({ person }: { person?: PersonIdentity | null }) {
  return person?.sharesName ? <span className="mj-secondary">{addressLine(person)}</span> : null;
}
