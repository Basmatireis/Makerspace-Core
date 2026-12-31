import { listWorkingGroupPeople } from '../../api/generated/working-groups/working-groups';
import type { PersonChoice } from '../users/personAddress';
import { PersonPicker, type PersonPickerProps, type PickerSource } from '../users/PersonPicker';
import { workingGroupKeys } from './queries';

const teamPeople: PickerSource<PersonChoice> = {
  queryKey: workingGroupKeys.people(),
  search: ({ search }, options) => listWorkingGroupPeople({ search }, options),
  itemKey: (person) => person.id,
  // Visitors cannot be in a group, so who is checked in does not help.
  withoutPresent: true,
};

/** Picks somebody who can be in a working group. */
export function WorkingGroupPersonCombo(props: Omit<PersonPickerProps<PersonChoice>, 'source'>) {
  return <PersonPicker<PersonChoice> placeholder="Search by name or e-mail" {...props} source={teamPeople} />;
}
