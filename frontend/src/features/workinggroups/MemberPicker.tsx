import type { WorkingGroupMember } from '../../api/generated/models';
import type { PersonChoice } from '../users/personAddress';
import { PersonPicker, type PickerSource } from '../users/PersonPicker';

type Member = Pick<WorkingGroupMember, 'personId' | 'displayName' | 'sharesName' | 'email' | 'profileImageUrl'>;

const choice = ({ personId, ...person }: Member): PersonChoice => ({ id: personId, ...person });

/** The members are all there is to choose from, and they are at hand: nothing is searched. */
const noSearch: PickerSource<PersonChoice> = {
  queryKey: ['working-groups', 'member-picker'],
  search: () => Promise.resolve({ items: [] }),
  itemKey: (person) => person.id,
  withoutPresent: true,
};

/** Who does a task: the members of the group, listed at once. An empty field means nobody. */
export function MemberPicker({
  members,
  value,
  current,
  onChange,
  ...field
}: {
  id: string;
  titleText: string;
  hideLabel?: boolean;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  members: readonly Member[];
  value: string;
  /** Who has the task now, also after leaving the group. */
  current?: Member;
  onChange: (personId: string) => void;
}) {
  const person =
    members.find((member) => member.personId === value) ?? (current?.personId === value ? current : undefined);
  return (
    <PersonPicker<PersonChoice>
      {...field}
      placeholder="Unassigned"
      source={noSearch}
      suggestions={members.map(choice)}
      onlySuggestions
      value={person ? choice(person) : null}
      onChange={(next) => onChange(next?.id ?? '')}
    />
  );
}
