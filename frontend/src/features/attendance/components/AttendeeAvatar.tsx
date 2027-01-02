import { PersonAvatar } from '../../users/PersonAvatar';
import type { Attendee } from '../today';

export function AttendeeAvatar({ person, size = 'sm' }: { person: Attendee; size?: 'sm' | 'md' }) {
  return (
    <PersonAvatar
      personId={person.personId}
      name={person.name}
      profileImage={person.imageUrl ? { downloadUrl: person.imageUrl } : null}
      size={size}
      decorative
    />
  );
}
