import { UserAvatarFilled } from '@carbon/icons-react';
import type { PersonIdentity } from './personAddress';

/** The picture beside a name. Without one a neutral figure: initials would not tell two equal names apart. */
export function PersonPhoto({ person }: { person: PersonIdentity }) {
  return person.profileImageUrl ? (
    <img className="person-avatar person-avatar--sm" src={person.profileImageUrl} alt="" />
  ) : (
    <UserAvatarFilled size={32} className="person-no-photo" aria-hidden="true" />
  );
}
