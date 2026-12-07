import { WarningAlt } from '@carbon/icons-react';
import { Checkbox, Link as CarbonLink } from '@carbon/react';
import { Fragment, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { addCalendarDays } from '../../../app/dateTime';
import { dateOf, dayMonth, isoWeek, longDate, mondayOf, relativeDay } from '../../opendays/model/dates';
import {
  conflictOf,
  inShift,
  joinState,
  type AttendTarget,
  type Position,
  type ProtoEvent,
  type Session,
  type Shift,
  type ShiftRef,
} from './model';
import { AttendDots, DateBlock, JoinButton, PlaceDots, shiftTime } from './parts';
import { AttendButton, PolicyTag } from './policy';
import { usePrototype } from './store';

/**
 * PROTOTYPE: the shift list in the Open Days style. One row per shift; a shift with several positions gets one
 * sub-row per position, like the timeslots of an open day. Every row that has a free place for the viewer carries
 * its own Join button, so signing up is one click from the list.
 */
export function ShiftList({
  refs,
  group,
  showEvent,
  positions,
  selectedId,
  onSelect,
  sessions,
  onAttendees,
  selection,
}: {
  refs: ShiftRef[];
  group: 'week' | 'day';
  showEvent: boolean;
  /** Which positions of a shift to list (all by default). */
  positions?: (ref: ShiftRef, position: Position) => boolean;
  selectedId: string | null;
  onSelect: (shiftId: string) => void;
  /** Programme items to interleave: each one heads the shifts linked to it, the rest sit by start time. */
  sessions?: { list: Session[]; render: (session: Session, showDate: boolean) => ReactNode };
  /** Opens the attendee list of a shift that takes registrations. */
  onAttendees?: (target: AttendTarget) => void;
  /** Select mode for changing several items at once, like Select on Open Days. Keys are `shift:<id>`. */
  selection?: { checked: ReadonlySet<string>; toggle: (key: string) => void };
}) {
  const { events, persona } = usePrototype();
  const today = dateOf(new Date());
  type Entry = { kind: 'shift'; ref: ShiftRef; sort: string } | { kind: 'session'; session: Session; sort: string };
  const groups = new Map<string, Entry[]>();
  const add = (startsAt: string, entry: Entry) => {
    const date = dateOf(startsAt);
    const key = group === 'week' ? mondayOf(date) : date;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  };
  const byId = new Map((sessions?.list ?? []).map((item) => [item.id, item]));
  for (const session of sessions?.list ?? [])
    add(session.startsAt, { kind: 'session', session, sort: `${session.startsAt}|0` });
  for (const ref of refs) {
    const head = ref.shift.sessionId ? byId.get(ref.shift.sessionId) : undefined;
    // A shift linked to a programme item sits under it; others by their own start.
    add(ref.shift.startsAt, {
      kind: 'shift',
      ref,
      sort: head ? `${head.startsAt}|1|${ref.shift.startsAt}` : `${ref.shift.startsAt}|1`,
    });
  }
  for (const list of groups.values()) list.sort((a, b) => a.sort.localeCompare(b.sort));
  const sortedGroups = [...groups].sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className={`od-list evp-list${selection ? ' is-selecting' : ''}`} role="list">
      <div className="od-row od-row--head evp-row" aria-hidden="true">
        <span>Date</span>
        <span>Time</span>
        <span>{showEvent ? 'Event · shift' : sessions ? 'Programme and shifts' : 'Shift'}</span>
        <span className="evp-places-head">Places</span>
        <span />
      </div>
      {sortedGroups.map(([key, entries]) => (
        <Fragment key={key}>
          <div
            className={`od-week${key === (group === 'week' ? mondayOf(today) : today) ? ' is-now' : ''}`}
            role="presentation"
          >
            {group === 'week' ? (
              <>
                <span>Week {isoWeek(key)}</span>
                <small>
                  {dayMonth(key)} – {dayMonth(addCalendarDays(key, 6))}
                  {key === mondayOf(today) ? ' · this week' : ''}
                </small>
              </>
            ) : (
              <span>{longDate(key)}</span>
            )}
          </div>
          {entries.map((entry, index) => {
            const previous = entries[index - 1];
            const previousDate =
              previous && dateOf(previous.kind === 'shift' ? previous.ref.shift.startsAt : previous.session.startsAt);
            if (entry.kind === 'session')
              return (
                <Fragment key={entry.session.id}>
                  {sessions?.render(entry.session, previousDate !== dateOf(entry.session.startsAt))}
                </Fragment>
              );
            const ref = entry.ref;
            const { event, shift } = ref;
            const shown = shift.positions
              .filter((item) => (positions ? positions(ref, item) : true))
              .sort((a, b) => rank(ref, a, persona) - rank(ref, b, persona));
            const single = shown.length === 1 ? shown[0] : null;
            const sameDate =
              previous !== undefined &&
              dateOf(previous.kind === 'shift' ? previous.ref.shift.startsAt : previous.session.startsAt) ===
                dateOf(shift.startsAt);
            const underSession = Boolean(shift.sessionId && byId.has(shift.sessionId));
            const date = dateOf(shift.startsAt);
            const relative = relativeDay(date, today);
            const conflict = inShift(shift) ? undefined : conflictOf(events, shift);
            const mine = inShift(shift);
            const state = mine
              ? 'mine'
              : shown.some((item) => joinState(event, shift, item, persona).kind === 'joinable')
                ? 'open'
                : 'neutral';
            const key = `shift:${shift.id}`;
            const checked = Boolean(selection?.checked.has(key));
            const select = () => (selection ? selection.toggle(key) : onSelect(shift.id));
            const highlighted = selection ? checked : selectedId === shift.id;
            const onKey = (press: KeyboardEvent) => {
              if (press.target === press.currentTarget && (press.key === 'Enter' || press.key === ' ')) {
                press.preventDefault();
                select();
              }
            };
            return (
              <Fragment key={shift.id}>
                {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the row holds its own buttons; Enter and Space open it, like the click */}
                <div
                  className={`od-row evp-row state-${state}${highlighted ? ' is-selected' : ''}${single && !shift.attendance ? '' : ' has-slots'}${underSession ? ' evp-in-session' : ''}${showEvent ? ' evp-tinted' : ''}`}
                  style={showEvent ? tintOf(event.accent) : undefined}
                  role="listitem"
                  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard entry to the row's click action
                  tabIndex={0}
                  aria-current={selectedId === shift.id ? 'true' : undefined}
                  aria-label={`${shift.name}, ${longDate(date)}, ${shiftTime(shift)}`}
                  onClick={select}
                  onKeyDown={onKey}
                >
                  {selection && (
                    <span className="od-check" role="presentation" onClick={(click) => click.stopPropagation()}>
                      <Checkbox
                        id={`evp-check-${shift.id}`}
                        labelText={`Select ${shift.name} ${shiftTime(shift)}`}
                        hideLabel
                        checked={checked}
                        onChange={() => selection.toggle(key)}
                      />
                    </span>
                  )}
                  <DateBlock instant={sameDate ? undefined : shift.startsAt} />
                  <span className="od-when">
                    <b>{shiftTime(shift)}</b>
                    {relative && !sameDate && <small>{relative}</small>}
                  </span>
                  <span className="evp-what">
                    {showEvent && (
                      <CarbonLink
                        as={Link}
                        to={`/events/prototype/${event.id}`}
                        onClick={(click: React.MouseEvent) => click.stopPropagation()}
                        className="evp-what__event"
                      >
                        <i className="evp-dot" style={{ background: event.accent }} aria-hidden="true" />
                        {event.name}
                      </CarbonLink>
                    )}
                    <b>
                      {shift.name}
                      {single && single.name !== shift.name && <span className="evp-pos"> · {single.name}</span>}
                    </b>
                    {conflict && (
                      <small className="evp-conflict">
                        <WarningAlt size={12} aria-hidden="true" /> Overlaps your shift “{conflict.shift.name}”
                      </small>
                    )}
                  </span>
                  <span className="od-col">
                    {single && <PlaceDots event={event} shift={shift} position={single} fan />}
                  </span>
                  <span className="od-act">
                    {selection ? null : single ? (
                      <RowAction event={event} shift={shift} position={single} />
                    ) : (
                      <span className="evp-act-note">{shown.length} positions</span>
                    )}
                  </span>
                </div>
                {!single &&
                  shown.map((item) => (
                    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- mouse shortcut to the detail the shift row opens from the keyboard
                    <div
                      key={item.id}
                      className={`od-row od-row--slot evp-row state-${joinState(event, shift, item, persona).kind === 'mine' ? 'mine' : joinState(event, shift, item, persona).kind === 'joinable' ? 'open' : 'neutral'}${selectedId === shift.id ? ' is-selected' : ''}${showEvent ? ' evp-tinted' : ''}`}
                      style={showEvent ? tintOf(event.accent) : undefined}
                      role="listitem"
                      aria-label={`${shift.name}: ${item.name}`}
                      onClick={select}
                    >
                      <span className="od-date od-date--same" aria-hidden="true" />
                      <span />
                      <span className="od-when--slot evp-slotname">{item.name}</span>
                      <span className="od-col">
                        <PlaceDots event={event} shift={shift} position={item} fan />
                      </span>
                      <span className="od-act">
                        {!selection && <RowAction event={event} shift={shift} position={item} />}
                      </span>
                    </div>
                  ))}
                {shift.attendance && (
                  // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- the Attendees button is the keyboard path
                  <div
                    className={`od-row od-row--slot evp-row evp-row--attend state-neutral${highlighted ? ' is-selected' : ''}${showEvent ? ' evp-tinted' : ''}`}
                    style={showEvent ? tintOf(event.accent) : undefined}
                    role="listitem"
                    aria-label={`${shift.name}: attendees`}
                    onClick={() => (selection ? select() : onAttendees?.({ eventId: event.id, shiftId: shift.id }))}
                  >
                    <span className="od-date od-date--same" aria-hidden="true" />
                    <span />
                    <span className="od-when--slot evp-slotname">
                      Attendees <PolicyTag policy={shift.attendance.policy} />
                    </span>
                    <span className="od-col">
                      <AttendDots attendance={shift.attendance} />
                    </span>
                    <span className="od-act" onClick={(click) => click.stopPropagation()} role="presentation">
                      {!selection && <AttendButton event={event} target={{ eventId: event.id, shiftId: shift.id }} />}
                    </span>
                  </div>
                )}
              </Fragment>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}

function rank(ref: ShiftRef, position: Position, persona: Parameters<typeof joinState>[3]) {
  const kind = joinState(ref.event, ref.shift, position, persona).kind;
  return kind === 'mine' ? 0 : kind === 'joinable' ? 1 : 2;
}

/** Join or Leave; where neither applies, a quiet note says why, so no separate "For you" column is needed. */
function RowAction({ event, shift, position }: { event: ProtoEvent; shift: Shift; position: Position }) {
  const { persona } = usePrototype();
  const state = joinState(event, shift, position, persona);
  if (state.kind === 'mine' || state.kind === 'joinable')
    return <JoinButton event={event} shift={shift} position={position} />;
  const note =
    state.kind === 'full'
      ? 'Full'
      : state.kind === 'role'
        ? `${state.roles.join(' or ')} only`
        : state.kind === 'training'
          ? `Needs ${state.missing.join(', ')} training`
          : state.kind === 'in-shift'
            ? 'In this shift'
            : null;
  return note ? <span className="evp-act-note">{note}</span> : null;
}

/** In lists that mix events, each row takes a faint wash of its event's colour. */
function tintOf(accent: string): CSSProperties {
  return { '--evp-tint': accent } as CSSProperties;
}
