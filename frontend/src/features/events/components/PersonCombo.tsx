import type { EventPersonOption } from '../../../api/generated/models';
import { listEventPeople } from '../../../api/generated/events/events';
import type { PersonChoice } from '../../users/personAddress';
import { PersonPicker, type PersonPickerProps, type PickerSource } from '../../users/PersonPicker';
import { eventPersonChoice } from '../eventPerson';
import { eventKeys } from '../queries';

const eventPeople: PickerSource<PersonChoice> = {
  queryKey: eventKeys.people(),
  search: async ({ search, checkedIn }, options) => {
    const { items } = await listEventPeople({ search, checkedIn }, options);
    return { items: items.map((person: EventPersonOption) => eventPersonChoice(person)) };
  },
  itemKey: (person) => person.id,
};
const eventTeam: PickerSource<PersonChoice> = { ...eventPeople, withoutPresent: true };

/** Picks somebody an event may use. `teamOnly` fields name who does the work, so who is checked in does not help. */
export function PersonCombo({
  teamOnly = false,
  ...props
}: Omit<PersonPickerProps<PersonChoice>, 'source'> & { teamOnly?: boolean }) {
  return (
    <PersonPicker<PersonChoice>
      placeholder="Search by name or e-mail"
      {...props}
      source={teamOnly ? eventTeam : eventPeople}
    />
  );
}
