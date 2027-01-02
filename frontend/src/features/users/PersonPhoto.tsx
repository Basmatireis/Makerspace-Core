import { DrawnPicture } from './DrawnPicture';
import type { PersonIdentity } from './personAddress';

/** The picture beside a name; a drawn one where there is none or the caller may not see it. */
export function PersonPhoto({ person, personId }: { person: PersonIdentity; personId: string }) {
  const className = 'person-avatar person-avatar--sm';
  return person.profileImageUrl ? (
    <img className={className} src={person.profileImageUrl} alt="" loading="lazy" />
  ) : (
    <DrawnPicture className={className} personId={personId} />
  );
}
