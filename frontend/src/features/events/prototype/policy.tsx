/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: the attend hook lives beside its button */
import { Checkmark } from '@carbon/icons-react';
import { Button, Checkbox, Dropdown, FilterableMultiSelect, RadioButton, RadioButtonGroup, Tag } from '@carbon/react';
import { useNotify } from '../../../app/toasts';
import {
  attendanceOf,
  attendState,
  targetName,
  type Attendance,
  type AttendTarget,
  placesLeft,
  policyLabel,
  ROLES,
  TRAININGS,
  type Policy,
  type ProtoEvent,
  type Role,
  type Who,
} from './model';
import { usePrototype } from './store';

const WHO: { id: Who; label: string; helper: string }[] = [
  { id: 'roles', label: 'Members with a role', helper: 'Only members whose membership role you pick.' },
  { id: 'members', label: 'Members', helper: 'Anyone with an account, signed in.' },
  {
    id: 'verified',
    label: 'Anyone with name and e-mail',
    helper: 'No account needed. They confirm their e-mail with a code and get a link to cancel.',
  },
  { id: 'anonymous', label: 'Anyone, anonymous', helper: 'No details at all, only counted. They cannot cancel later.' },
];

/**
 * PROTOTYPE: who may sign up. The same control sets it for attendees of an event and for each shift position.
 * `radio` is the full form (attendee settings), `compact` a dropdown for the shift panel.
 */
export function PolicyEditor({
  id,
  value,
  onChange,
  variant = 'radio',
  size = 'sm',
}: {
  id: string;
  value: Policy;
  onChange: (policy: Policy) => void;
  variant?: 'radio' | 'compact';
  /** Field size in the compact variant, to line up with the fields next to it. */
  size?: 'sm' | 'md';
}) {
  const setWho = (who: Who) =>
    onChange({
      who,
      roles: who === 'roles' ? (value.roles.length ? value.roles : ['Supervisor']) : [],
      showPublicly: value.showPublicly,
      trainings: who === 'roles' || who === 'members' ? value.trainings : [],
    });
  const trainings =
    value.who === 'roles' || value.who === 'members' ? (
      <FilterableMultiSelect<string>
        key={`${id}-trainings`}
        id={`${id}-trainings`}
        titleText="Required trainings"
        placeholder="None"
        helperText={
          value.trainings?.length
            ? `Only people trained on ${value.trainings.join(', ')}.`
            : 'Optional. From the trainings recorded in the app.'
        }
        size={variant === 'compact' ? size : 'md'}
        items={[...TRAININGS]}
        itemToString={(item) => item ?? ''}
        initialSelectedItems={value.trainings ?? []}
        onChange={({ selectedItems }) => onChange({ ...value, trainings: [...(selectedItems ?? [])] })}
      />
    ) : null;
  const visibility =
    value.who === 'roles' || value.who === 'members' ? (
      <Checkbox
        id={`${id}-public`}
        labelText="Show on the public page"
        helperText={
          value.showPublicly
            ? 'Visitors see it with a Sign in button.'
            : 'Hidden from visitors. Members find it in the app.'
        }
        checked={Boolean(value.showPublicly)}
        onChange={(_change, { checked }) => onChange({ ...value, showPublicly: checked })}
      />
    ) : null;
  const roles =
    value.who === 'roles' ? (
      <FilterableMultiSelect<Role>
        id={`${id}-roles`}
        titleText="Roles"
        placeholder="Pick roles"
        helperText={value.roles.length ? `Selected: ${value.roles.join(', ')}` : 'Pick at least one role.'}
        size={variant === 'compact' ? size : 'md'}
        items={[...ROLES]}
        itemToString={(item) => item ?? ''}
        initialSelectedItems={value.roles}
        onChange={({ selectedItems }) => onChange({ ...value, who: 'roles', roles: (selectedItems ?? []) as Role[] })}
      />
    ) : null;
  if (variant === 'compact')
    return (
      <div className="evp-policy evp-policy--compact">
        <Dropdown<(typeof WHO)[number]>
          id={`${id}-who`}
          titleText="Who can sign up"
          label="Who can sign up"
          size={size}
          items={WHO}
          itemToString={(item) => item?.label ?? ''}
          selectedItem={WHO.find((item) => item.id === value.who)}
          onChange={({ selectedItem }) => selectedItem && setWho(selectedItem.id)}
        />
        {roles}
        {trainings}
        {visibility}
      </div>
    );
  return (
    <div className="evp-policy">
      <RadioButtonGroup
        legendText="Who can sign up"
        name={`${id}-who`}
        orientation="vertical"
        valueSelected={value.who}
        onChange={(selected) => setWho(selected as Who)}
      >
        {WHO.map((item) => (
          <RadioButton
            key={item.id}
            id={`${id}-${item.id}`}
            value={item.id}
            labelText={
              <span className="evp-radio">
                {item.label}
                <small>{item.helper}</small>
              </span>
            }
          />
        ))}
      </RadioButtonGroup>
      {roles}
      {trainings}
      {visibility}
    </div>
  );
}

export function PolicyTag({ policy }: { policy: Policy }) {
  const type = policy.who === 'roles' ? 'purple' : policy.who === 'members' ? 'cool-gray' : 'teal';
  return (
    <Tag size="sm" type={type}>
      {policyLabel(policy)}
    </Tag>
  );
}

/** Attendance at a glance: "7 of 12" (or "7 coming" without a limit). */
export function attendanceLabel(event: ProtoEvent, attendance: Attendance | null = event.attendance): string {
  if (!attendance) return '—';
  return attendance.capacity === null
    ? `${attendance.attendees.length} coming`
    : `${attendance.attendees.length} of ${attendance.capacity}`;
}

/** One click registers the signed-in member as an attendee; the toast offers Undo, like Join for shifts. */
export function AttendButton({
  event,
  target = { eventId: event.id },
  size = 'sm',
}: {
  event: ProtoEvent;
  target?: AttendTarget;
  size?: 'sm' | 'md';
}) {
  const { persona, attend, unattend } = usePrototype();
  const notify = useNotify();
  const attendance = attendanceOf(event, target);
  const name = targetName(event, target);
  const state = attendState(event, persona, attendance);
  if (state === 'none') return null;
  if (state === 'registered')
    return (
      <span className="evp-attend">
        <Tag size="sm" type="green" renderIcon={Checkmark}>
          You're coming
        </Tag>
        <Button
          kind="ghost"
          size={size}
          onClick={(click) => {
            click.stopPropagation();
            unattend(target);
            notify({
              kind: 'info',
              title: `You cancelled: ${name}`,
              action: { label: 'Undo', run: () => attend(target) },
            });
          }}
        >
          Cancel
        </Button>
      </span>
    );
  if (state === 'open')
    return (
      <Button
        kind="tertiary"
        size={size}
        onClick={(click) => {
          click.stopPropagation();
          attend(target);
          notify({
            kind: 'success',
            title: `You're coming: ${name}`,
            subtitle: attendance && placesLeft(attendance) !== null ? 'Your place is reserved.' : undefined,
            action: { label: 'Undo', run: () => unattend(target) },
          });
        }}
      >
        Register
      </Button>
    );
  if (state === 'role' && attendance) return <PolicyTag policy={attendance.policy} />;
  if (state === 'full')
    return (
      <Tag size="sm" type="gray">
        Full
      </Tag>
    );
  return null;
}
