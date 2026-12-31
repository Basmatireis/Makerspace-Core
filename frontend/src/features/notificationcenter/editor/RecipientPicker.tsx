import { DismissibleTag, MultiSelect } from '@carbon/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { NotificationCatalog } from '../../../api/generated/models';
import { fullRoleCatalogOptions } from '../../roles/queries';
import { PersonPicker } from '../../users/PersonPicker';
import { peopleSource, personOptions } from '../../users/queries';
import { recipientGroups, type Definition } from '../ruleModel';
import { recipientLabel, type NameLookup } from '../ruleText';

type Item = { id: string; label: string };

type Props = {
  id: string;
  catalog: NotificationCatalog;
  definition: Definition;
  lookup: NameLookup;
  value: string[];
  onChange: (next: string[]) => void;
};

/** Dynamic recipients of the rule's context and roles in one multi-select; people are found by search. */
export function RecipientPicker({ id, catalog, definition, lookup, value, onChange }: Props) {
  const queryClient = useQueryClient();
  const roles = useQuery(fullRoleCatalogOptions);
  const items: Item[] = [
    ...recipientGroups(catalog, definition).flatMap((group) =>
      group.choices.map((choice) => ({ id: choice.key, label: `${group.label}: ${choice.label}` })),
    ),
    ...(roles.data ?? []).map((role) => ({ id: `role:${role.id}`, label: `Role: ${role.name}` })),
  ];
  const itemIds = new Set(items.map((item) => item.id));
  const selected = items.filter((item) => value.includes(item.id));
  const people = value.filter((key) => key.startsWith('person:'));
  // Keys the context no longer offers stay visible so they can be removed.
  const stray = value.filter((key) => !itemIds.has(key) && !key.startsWith('person:'));
  const remove = (key: string) => onChange(value.filter((entry) => entry !== key));

  return (
    <div className="nc-recipients">
      <MultiSelect<Item>
        id={`${id}-recipients`}
        titleText="To"
        label="Choose recipients"
        items={items}
        itemToString={(item) => item?.label ?? ''}
        selectedItems={selected}
        onChange={({ selectedItems }) =>
          onChange([...(selectedItems ?? []).map((item) => item.id), ...people, ...stray])
        }
      />
      <PersonPicker
        id={`${id}-person`}
        titleText="Add a person"
        placeholder="Search by name or e-mail"
        source={peopleSource}
        accepts={(person) => !value.includes(`person:${person.id}`)}
        clearOnPick
        value={null}
        onChange={(person) => {
          if (!person) return;
          queryClient.setQueryData(personOptions(person.id).queryKey, person.person);
          onChange([...value, `person:${person.id}`]);
        }}
      />
      {[...people, ...stray].length > 0 && (
        <div className="nc-recipients__tags">
          {[...people, ...stray].map((key) => {
            const email = lookup.emails[key.slice('person:'.length)];
            const label = [recipientLabel(key, catalog, definition, lookup), email].filter(Boolean).join(' · ');
            return (
              <DismissibleTag
                key={key}
                type={key.startsWith('person:') ? 'gray' : 'warm-gray'}
                size="md"
                className="nc-recipients__tag"
                text={label}
                title={`Remove ${label}`}
                onClose={() => remove(key)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
