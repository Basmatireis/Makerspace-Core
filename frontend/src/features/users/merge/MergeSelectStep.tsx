import { Button, RadioButton, Stack, Tag } from '@carbon/react';
import { Close } from '@carbon/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import type { Person } from '../../../api/generated/models';
import { PersonPicker } from '../PersonPicker';
import { peopleKeys, peopleSource } from '../queries';
import { MAX_MERGE_PEOPLE } from './mergeFields';
import { PersonAvatar } from '../PersonAvatar';

// Two records of one person are merged; whether they are here says nothing about that.
const mergeSource = { ...peopleSource, withoutPresent: true };

const personName = (person: Person) => `${person.firstName} ${person.lastName}`;

/** Step 1: who is merged, and which of them stays. */
export function MergeSelectStep({
  people,
  targetId,
  onAdd,
  onRemove,
  onTarget,
}: {
  people: Person[];
  targetId: string | null;
  onAdd: (person: Person) => void;
  onRemove: (personId: string) => void;
  onTarget: (personId: string) => void;
}) {
  const queryClient = useQueryClient();
  const selected = new Set(people.map((person) => person.id));
  const full = people.length >= MAX_MERGE_PEOPLE;

  return (
    <Stack gap={6}>
      <fieldset className="people-merge__targets">
        <legend className="cds--label">Person that stays (the others are deleted)</legend>
        {people.map((person) => (
          <div key={person.id} className="people-merge__person">
            <RadioButton
              id={`merge-target-${person.id}`}
              name="merge-target"
              labelText={personName(person)}
              checked={targetId === person.id}
              onChange={() => onTarget(person.id)}
            />
            <PersonAvatar
              firstName={person.firstName}
              lastName={person.lastName}
              profileImage={person.profileImage}
              size="sm"
              decorative
            />
            {person.email && <Tag size="sm">{person.email}</Tag>}
            <Button
              kind="ghost"
              size="sm"
              hasIconOnly
              renderIcon={Close}
              iconDescription={`Remove ${personName(person)}`}
              onClick={() => onRemove(person.id)}
            />
          </div>
        ))}
      </fieldset>
      <div className="people-merge__search">
        <PersonPicker
          id="merge-add-person"
          titleText="Add a person"
          helperText={full ? `At most ${MAX_MERGE_PEOPLE} people can be merged at once.` : undefined}
          placeholder="Search by name or e-mail"
          disabled={full}
          source={mergeSource}
          accepts={(person) => !selected.has(person.id)}
          clearOnPick
          value={null}
          onChange={(picked) => {
            if (!picked) return;
            const { person } = picked;
            queryClient.setQueryData(peopleKeys.detail(person.id), person);
            onAdd(person);
          }}
        />
      </div>
    </Stack>
  );
}
