/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: small helpers and hooks live beside the parts that use them */
import { Checkmark } from '@carbon/icons-react';
import { Button, ContentSwitcher, Switch, Tag } from '@carbon/react';
import { useNotify } from '../../../app/toasts';
import { dateOf, dayOfMonth, monthShort, timeRange, weekdayShort } from '../../opendays/model/dates';
import {
  ME,
  free,
  initials,
  isMine,
  joinState,
  type Attendance,
  type Persona,
  type Position,
  type ProtoEvent,
  type Shift,
} from './model';
import { Fan } from './fan';
import { usePrototype } from './store';

/** PROTOTYPE: the strip on every prototype page that says it is sample data and switches the viewer's role. */
export function PrototypeBar() {
  const { inlineBar } = usePrototype();
  if (!inlineBar) return null;
  return (
    <div className="evp-bar" role="note">
      <span>
        <strong>Prototype</strong> · sample data, nothing is saved. View as
      </span>
      <PersonaSwitch />
    </div>
  );
}

/** The "View as" switch on its own, for the standalone header. */
export function PersonaSwitch() {
  const { persona, setPersona } = usePrototype();
  const personas: { id: Persona; label: string }[] = [
    { id: 'supervisor', label: 'Supervisor' },
    { id: 'trainee', label: 'Trainee' },
    { id: 'organizer', label: 'Organizer' },
  ];
  return (
    <ContentSwitcher
      size="sm"
      selectedIndex={personas.findIndex((item) => item.id === persona)}
      onChange={({ index }) => setPersona(personas[index ?? 0].id)}
    >
      {personas.map((item) => (
        <Switch key={item.id} name={item.id} text={item.label} />
      ))}
    </ContentSwitcher>
  );
}

export function DateBlock({ instant }: { instant?: string }) {
  if (!instant) return <span className="od-date od-date--same" aria-hidden="true" />;
  const date = dateOf(instant);
  return (
    <span className="od-date">
      <span className="od-date__wd">{weekdayShort(date)}</span>
      <span className="od-date__d">{dayOfMonth(date)}</span>
      <span className="od-date__m">{monthShort(date)}</span>
    </span>
  );
}

export const shiftTime = (shift: Shift) => timeRange(shift.startsAt, shift.endsAt);

/** The places of one position as avatars, in the Open Days style: green = you, blue ring = free and yours to take. */
export function PlaceDots({
  event,
  shift,
  position,
  max,
  fan = false,
}: {
  event: ProtoEvent;
  shift: Shift;
  position: Position;
  max?: number;
  /** Overlapping avatars, the leftmost at the bottom of the stack and the rightmost on top. */
  fan?: boolean;
}) {
  max ??= fan ? 10 : 4;
  const { persona } = usePrototype();
  const forMe = joinState(event, shift, position, persona).kind === 'joinable';
  const taken = position.helpers.map((helper) => (
    <i
      key={helper.id}
      className={`od-av${helper.id === ME.id ? ' is-me' : ''}`}
      title={helper.id === ME.id ? 'You' : helper.name}
    >
      {initials(helper.name)}
    </i>
  ));
  const empty = Array.from({ length: free(position) }, (_, index) => (
    <i key={`free-${index}`} className={`od-av od-av--free${forMe ? ' is-for-me' : ' is-needed'}`} />
  ));
  const all = [...taken, ...empty];
  if (fan)
    return (
      <Fan
        dots={all}
        max={max}
        count={`${position.helpers.length}/${position.required}`}
        label={`${position.name}: ${position.helpers.length} of ${position.required}`}
      />
    );
  const shown =
    all.length > max
      ? [
          ...all.slice(0, max - 1),
          <i key="more" className="od-av od-av--more">
            +{all.length - max + 1}
          </i>,
        ]
      : all;
  return (
    <span className="od-places" title={`${position.name}: ${position.helpers.length} of ${position.required}`}>
      <span className={`od-places__dots${fan ? ' evp-fan' : ''}`}>{shown}</span>
      <span className="od-places__n">
        {position.helpers.length}/{position.required}
      </span>
    </span>
  );
}

/** What the row says to the viewer about one position. */
/** Attendees as a fan of avatars with the free places after them, like the helper places. */
export function AttendDots({
  attendance,
  max = 10,
  onClick,
}: {
  attendance: Attendance;
  max?: number;
  onClick?: () => void;
}) {
  const people = attendance.attendees.map((person) => (
    <i
      key={person.id}
      className={`od-av${person.id === ME.id ? ' is-me' : person.kind === 'anonymous' ? ' od-av--anon' : ''}`}
      title={person.id === ME.id ? 'You' : person.kind === 'anonymous' ? 'Anonymous' : person.name}
    >
      {person.kind === 'anonymous' ? '' : initials(person.name)}
    </i>
  ));
  const left = attendance.capacity === null ? 0 : Math.max(0, attendance.capacity - attendance.attendees.length);
  const free = Array.from({ length: left }, (_, index) => <i key={`free-${index}`} className="od-av od-av--free" />);
  return (
    <Fan
      dots={[...people, ...free]}
      max={max}
      onClick={onClick}
      label={onClick ? 'Show attendees' : undefined}
      count={
        attendance.capacity === null
          ? `${attendance.attendees.length} coming`
          : `${attendance.attendees.length}/${attendance.capacity}`
      }
    />
  );
}

export function PositionState({ event, shift, position }: { event: ProtoEvent; shift: Shift; position: Position }) {
  const { persona } = usePrototype();
  const state = joinState(event, shift, position, persona);
  switch (state.kind) {
    case 'mine':
      return (
        <Tag size="sm" type="green" renderIcon={Checkmark}>
          You're in
        </Tag>
      );
    case 'joinable':
      return (
        <Tag size="sm" type="red">
          {free(position) === 1 ? '1 place free' : `${free(position)} places free`}
        </Tag>
      );
    case 'full':
      return (
        <Tag size="sm" type="gray">
          Full
        </Tag>
      );
    case 'role':
      return (
        <Tag size="sm" type="purple">
          {state.roles.join(' or ')} only
        </Tag>
      );
    case 'training':
      return (
        <Tag size="sm" type="purple">
          Needs {state.missing.join(', ')}
        </Tag>
      );
    case 'in-shift':
      return (
        <Tag size="sm" type="cool-gray">
          You're in this shift
        </Tag>
      );
    default:
      return null;
  }
}

/**
 * One click signs up: no dialog, no confirmation. The toast offers Undo instead, which is quicker for the common case
 * and still forgiving for a mis-click.
 */
export function useJoin() {
  const { join, leave } = usePrototype();
  const notify = useNotify();
  return (event: ProtoEvent, shift: Shift, position: Position) => {
    join(position.id);
    notify({
      kind: 'success',
      title: `You're in: ${shift.name}`,
      subtitle: `${position.name} · ${event.name}, ${shiftTime(shift)}`,
      action: { label: 'Undo', run: () => leave(position.id) },
    });
  };
}

export function useLeave() {
  const { join, leave } = usePrototype();
  const notify = useNotify();
  return (shift: Shift, position: Position) => {
    leave(position.id);
    notify({
      kind: 'info',
      title: `You left ${shift.name}`,
      subtitle: `Your place as ${position.name} is open again.`,
      action: { label: 'Undo', run: () => join(position.id) },
    });
  };
}

export function JoinButton({
  event,
  shift,
  position,
  label = 'Join',
  kind = 'tertiary',
}: {
  event: ProtoEvent;
  shift: Shift;
  position: Position;
  label?: string;
  kind?: 'primary' | 'tertiary';
}) {
  const { persona } = usePrototype();
  const doJoin = useJoin();
  const doLeave = useLeave();
  if (isMine(position))
    return (
      <Button
        kind="ghost"
        size="sm"
        onClick={(click) => {
          click.stopPropagation();
          doLeave(shift, position);
        }}
      >
        Leave
      </Button>
    );
  if (joinState(event, shift, position, persona).kind !== 'joinable') return null;
  return (
    <Button
      kind={kind}
      size="sm"
      onClick={(click) => {
        click.stopPropagation();
        doJoin(event, shift, position);
      }}
    >
      {label}
    </Button>
  );
}

export const STATUS_TAG: Record<ProtoEvent['status'], { label: string; type: 'gray' | 'green' | 'blue' | 'red' }> = {
  draft: { label: 'Draft', type: 'gray' },
  confirmed: { label: 'Confirmed', type: 'green' },
  completed: { label: 'Completed', type: 'blue' },
  cancelled: { label: 'Cancelled', type: 'red' },
};

export function StatusTag({ event }: { event: ProtoEvent }) {
  const info = STATUS_TAG[event.status];
  return (
    <Tag size="sm" type={info.type}>
      {info.label}
    </Tag>
  );
}
