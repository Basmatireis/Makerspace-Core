import { useQuery } from '@tanstack/react-query';
import type { WorkingGroupPerson } from '../../api/generated/models';
import { useCurrentUser } from '../auth/auth';
import { MemberPicker } from './MemberPicker';
import { editableWorkingGroups, workingGroupsOptions } from './queries';
import { WorkingGroupPersonCombo } from './WorkingGroupPersonCombo';

type Choice = WorkingGroupPerson & { sharesName?: boolean; email?: string };

/**
 * Who does a to-do of the whole makerspace. Everybody may take it while nobody has it, and give it back; group leads and management may look up people and
 * give it to anybody on the team. The API decides again.
 */
export function MakerspaceAssigneePicker({
  value,
  onChange,
  ...field
}: {
  id: string;
  titleText: string;
  hideLabel?: boolean;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  value: Choice | null;
  onChange: (person: Choice | null) => void;
}) {
  const currentUser = useCurrentUser();
  const groups = useQuery(workingGroupsOptions);
  const mayAssign = editableWorkingGroups(currentUser, groups.data?.items ?? []).length > 0;
  if (mayAssign) {
    return (
      <WorkingGroupPersonCombo
        {...field}
        value={value && { ...value, id: value.personId }}
        onChange={(next) => onChange(next && { ...next, personId: next.id })}
      />
    );
  }
  const { person } = currentUser;
  const me = { personId: person.id, displayName: `${person.firstName} ${person.lastName}`.trim() };
  return (
    <MemberPicker
      {...field}
      disabled={field.disabled || (value !== null && value.personId !== me.personId)}
      members={[me]}
      value={value?.personId ?? ''}
      current={value ?? undefined}
      onChange={(id) => onChange(id === me.personId ? me : null)}
    />
  );
}
