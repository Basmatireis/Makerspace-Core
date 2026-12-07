import { Checkbox, Dropdown, FilterableMultiSelect, RadioButton, RadioButtonGroup } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import type { EventRole, EventTraining } from '../../../api/generated/models';
import { eventRolesQueryOptions, eventTrainingsQueryOptions } from '../queries';
import { WHO_OPTIONS, type SignupRules, type Who } from '../rules';

/**
 * Who may sign up, the same control for attendees and for each helper position: `radio` is the full form, `compact`
 * a dropdown for a row of the shift dialog. Roles and trainings come from the app; members-only rules can stay off
 * the public page.
 */
export function SignupRulesEditor({
  id,
  value,
  onChange,
  variant = 'radio',
  invalidRoles = false,
}: {
  id: string;
  value: SignupRules;
  onChange: (rules: SignupRules) => void;
  variant?: 'radio' | 'compact';
  invalidRoles?: boolean;
}) {
  const roles = useQuery(eventRolesQueryOptions());
  const trainings = useQuery(eventTrainingsQueryOptions());
  const roleItems: EventRole[] = roles.data?.items ?? [];
  const trainingItems: EventTraining[] = trainings.data?.items ?? [];
  const members = value.who === 'roles' || value.who === 'members';
  const size = variant === 'compact' ? 'md' : 'md';
  const setWho = (who: Who) =>
    onChange({
      who,
      roleIds: who === 'roles' ? value.roleIds : [],
      trainingIds: who === 'roles' || who === 'members' ? value.trainingIds : [],
      isPublic: who === 'roles' || who === 'members' ? value.isPublic : true,
    });

  const roleField =
    value.who === 'roles' ? (
      <FilterableMultiSelect<EventRole>
        key={`${id}-roles`}
        id={`${id}-roles`}
        titleText="Roles"
        placeholder="Pick roles"
        size={size}
        items={roleItems}
        itemToString={(item) => item?.name ?? ''}
        initialSelectedItems={roleItems.filter((role) => value.roleIds.includes(role.id))}
        invalid={invalidRoles}
        invalidText="Pick at least one role."
        onChange={({ selectedItems }) => onChange({ ...value, roleIds: (selectedItems ?? []).map((item) => item.id) })}
      />
    ) : null;
  const trainingField = members ? (
    <FilterableMultiSelect<EventTraining>
      key={`${id}-trainings-${trainingItems.length}`}
      id={`${id}-trainings`}
      titleText="Required trainings"
      placeholder="None"
      helperText={variant === 'radio' ? 'Optional. From the trainings recorded in the app.' : undefined}
      size={size}
      items={trainingItems}
      itemToString={(item) => item?.name ?? ''}
      initialSelectedItems={trainingItems.filter((training) => value.trainingIds.includes(training.id))}
      onChange={({ selectedItems }) =>
        onChange({ ...value, trainingIds: (selectedItems ?? []).map((item) => item.id) })
      }
    />
  ) : null;
  const visibility = members ? (
    <Checkbox
      id={`${id}-public`}
      labelText="Show on the public page"
      helperText={
        value.isPublic ? 'Visitors see it with a Sign in button.' : 'Hidden from visitors. Members find it in the app.'
      }
      checked={value.isPublic}
      onChange={(_, { checked }) => onChange({ ...value, isPublic: checked })}
    />
  ) : null;

  if (variant === 'compact')
    return (
      <div className="ev-rules ev-rules--compact">
        <Dropdown<(typeof WHO_OPTIONS)[number]>
          id={`${id}-who`}
          titleText="Who can sign up"
          label="Who can sign up"
          size={size}
          items={WHO_OPTIONS}
          itemToString={(item) => item?.label ?? ''}
          selectedItem={WHO_OPTIONS.find((item) => item.id === value.who)}
          onChange={({ selectedItem }) => selectedItem && setWho(selectedItem.id)}
        />
        {roleField}
        {trainingField}
        {visibility}
      </div>
    );
  return (
    <div className="ev-rules">
      <RadioButtonGroup
        legendText="Who can sign up"
        name={`${id}-who`}
        orientation="vertical"
        valueSelected={value.who}
        onChange={(selected) => setWho(selected as Who)}
      >
        {WHO_OPTIONS.map((item) => (
          <RadioButton
            key={item.id}
            id={`${id}-${item.id}`}
            value={item.id}
            labelText={
              <span className="evf-radio-label">
                {item.label}
                <span className="evf-radio-label__hint">{item.helper}</span>
              </span>
            }
          />
        ))}
      </RadioButtonGroup>
      {roleField}
      {trainingField}
      {visibility}
    </div>
  );
}
