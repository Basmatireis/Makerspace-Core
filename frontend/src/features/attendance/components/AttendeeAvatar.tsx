import { PersonAvatar } from '../../users/PersonAvatar';
import type { Attendee } from '../today';

export function AttendeeAvatar({ person, size = 'sm' }: { person: Attendee; size?: 'sm' | 'md' }) {
  const [first = '', ...rest] = person.name.split(' ');
  return (
    <PersonAvatar
      firstName={first}
      lastName={rest.at(-1) ?? ''}
      profileImage={person.imageUrl ? { downloadUrl: person.imageUrl } : null}
      size={size}
      decorative
    />
  );
}
