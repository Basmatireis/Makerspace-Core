import type { EventPersonOption } from '../../api/generated/models';
import type { PersonChoice } from '../users/personAddress';

export const eventPersonChoice = ({ firstName, lastName, ...person }: EventPersonOption): PersonChoice => ({
  ...person,
  displayName: `${firstName} ${lastName}`.trim(),
});
