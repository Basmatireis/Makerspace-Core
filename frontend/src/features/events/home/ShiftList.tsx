import { WarningAlt } from '@carbon/icons-react';
import { Link as CarbonLink, Tag } from '@carbon/react';
import { Fragment, type CSSProperties, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { EventParticipation, EventParticipationPosition } from '../../../api/generated/models';
import { addCalendarDays } from '../../../app/dateTime';
import { dateOf, dayMonth, isoWeek, longDate, mondayOf, relativeDay } from '../../opendays/model/dates';
import { fmtRange } from '../format';
import { AttendButton } from '../components/AttendButton';
import { accentOf, conflictOf, isMine, type RegistrationRef, type ShiftRef } from './model';
import { AttendDots, DateBlock, PlaceDots, RowAction } from './parts';

const rank = (position: EventParticipationPosition) => (isMine(position) ? 0 : position.joinable ? 1 : 2);

/**
 * Shifts across events in the Open Days list style, grouped by week. A shift with one position is one row; with
 * several, each position gets a sub-row. Every row with a free place for the viewer carries its own Join button, so
 * signing up is one click from the list.
 */
export function ShiftList({
  refs,
  registrations = [],
  events,
  positions,
  selectedId,
  onSelect,
  onSelectRegistration,
  onJoined,
}: {
  refs: ShiftRef[];
  /** Registrations listed between the shifts, by their time. */
  registrations?: RegistrationRef[];
  /** All listed events, for overlap hints. */
  events: EventParticipation[];
  /** Which positions of a shift to list (all by default). */
  positions?: (ref: ShiftRef, position: EventParticipationPosition) => boolean;
  selectedId: string | null;
  /** Selects a shift; selectedId is the shift's or the registration's id. */
  onSelect: (shiftId: string) => void;
  onSelectRegistration?: (attendanceId: string) => void;
  /** Called after a join, so the list can keep the row in place. */
  onJoined?: (shiftId: string) => void;
}) {
  const today = dateOf(new Date());
  type Entry = { at: string; ref?: ShiftRef; registration?: RegistrationRef };
  const all: Entry[] = [
    ...refs.map((ref) => ({ at: ref.shift.startsAt, ref })),
    ...registrations.map((registration) => ({ at: registration.startsAt, registration })),
  ];
  const groups = new Map<string, Entry[]>();
  for (const entry of all.sort((a, b) => a.at.localeCompare(b.at))) {
    const key = mondayOf(dateOf(entry.at));
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return (
    <div className="od-list evl-list" role="list">
      <div className="od-row od-row--head evl-row" aria-hidden="true">
        <span>Date</span>
        <span>Time</span>
        <span>Event · shift</span>
        <span className="evl-places-head">Places</span>
        <span />
      </div>
      {[...groups].map(([week, entries]) => (
        <Fragment key={week}>
          <div className={`od-week${week === mondayOf(today) ? ' is-now' : ''}`} role="presentation">
            <span>Week {isoWeek(week)}</span>
            <small>
              {dayMonth(week)} – {dayMonth(addCalendarDays(week, 6))}
              {week === mondayOf(today) ? ' · this week' : ''}
            </small>
          </div>
          {entries.map((entry, index) => {
            const sameDate = index > 0 && dateOf(entries[index - 1].at) === dateOf(entry.at);
            if (entry.registration)
              return (
                <RegistrationRow
                  key={`registration-${entry.registration.attendance.id}`}
                  registration={entry.registration}
                  sameDate={sameDate}
                  today={today}
                  selected={selectedId === entry.registration.attendance.id}
                  onSelect={onSelectRegistration}
                />
              );
            const ref = entry.ref!;
            const { event, shift } = ref;
            const shown = shift.positions
              .filter((item) => (positions ? positions(ref, item) : true))
              .sort((a, b) => rank(a) - rank(b));
            const single = shown.length === 1 ? shown[0] : null;
            const date = dateOf(shift.startsAt);
            const relative = relativeDay(date, today);
            const mine = shift.positions.some(isMine);
            const conflict = mine ? undefined : conflictOf(events, ref);
            const state = mine ? 'mine' : shown.some((item) => item.joinable) ? 'open' : 'neutral';
            const tint = { '--evl-tint': accentOf(event.eventId, event.eventColor) } as CSSProperties;
            const time = fmtRange(shift.startsAt, shift.endsAt);
            const onKey = (press: KeyboardEvent) => {
              if (press.target === press.currentTarget && (press.key === 'Enter' || press.key === ' ')) {
                press.preventDefault();
                onSelect(shift.id);
              }
            };
            return (
              <Fragment key={shift.id}>
                {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the row holds its own buttons; Enter and Space open it, like the click */}
                <div
                  className={`od-row evl-row evl-tinted state-${state}${selectedId === shift.id ? ' is-selected' : ''}${single ? '' : ' has-slots'}`}
                  style={tint}
                  role="listitem"
                  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard entry to the row's click action
                  tabIndex={0}
                  aria-current={selectedId === shift.id ? 'true' : undefined}
                  aria-label={`${event.eventName}: ${shift.name}, ${longDate(date)}, ${time}`}
                  onClick={() => onSelect(shift.id)}
                  onKeyDown={onKey}
                >
                  <DateBlock instant={sameDate ? undefined : shift.startsAt} />
                  <span className="od-when">
                    <b>{time}</b>
                    {relative && !sameDate && <small>{relative}</small>}
                  </span>
                  <span className="evl-what">
                    <CarbonLink
                      as={Link}
                      to={`/events/${event.eventId}`}
                      onClick={(click: React.MouseEvent) => click.stopPropagation()}
                      className="evl-what__event"
                    >
                      <i
                        className="evl-dot"
                        style={{ background: accentOf(event.eventId, event.eventColor) }}
                        aria-hidden="true"
                      />
                      {event.eventName}
                    </CarbonLink>
                    <b>
                      {shift.name}
                      {single && single.name !== shift.name && <span className="evl-pos"> · {single.name}</span>}
                      {event.invited && <InvitedTag />}
                    </b>
                    {conflict && (
                      <small className="evl-conflict">
                        <WarningAlt size={12} aria-hidden="true" /> Overlaps your shift “{conflict.shiftName}”
                      </small>
                    )}
                  </span>
                  <span className="od-col">{single && <PlaceDots position={single} />}</span>
                  <span className="od-act">
                    {single ? (
                      <RowAction refOf={ref} position={single} onJoined={onJoined} />
                    ) : (
                      <span className="evl-act-note">{shown.length} positions</span>
                    )}
                  </span>
                </div>
                {!single &&
                  shown.map((item) => (
                    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- mouse shortcut to the detail the shift row opens from the keyboard
                    <div
                      key={item.id}
                      className={`od-row od-row--slot evl-row evl-tinted state-${isMine(item) ? 'mine' : item.joinable ? 'open' : 'neutral'}${selectedId === shift.id ? ' is-selected' : ''}`}
                      style={tint}
                      role="listitem"
                      aria-label={`${shift.name}: ${item.name}`}
                      onClick={() => onSelect(shift.id)}
                    >
                      <span className="od-date od-date--same" aria-hidden="true" />
                      <span />
                      <span className="od-when--slot evl-slotname">{item.name}</span>
                      <span className="od-col">
                        <PlaceDots position={item} />
                      </span>
                      <span className="od-act">
                        <RowAction refOf={ref} position={item} onJoined={onJoined} />
                      </span>
                    </div>
                  ))}
              </Fragment>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}

/** A registration in the shift list: whole event or programme item, with Register for the signed-in member. */
function RegistrationRow({
  registration,
  sameDate,
  today,
  selected,
  onSelect,
}: {
  registration: RegistrationRef;
  sameDate: boolean;
  today: string;
  selected: boolean;
  onSelect?: (attendanceId: string) => void;
}) {
  const { event, attendance, name, startsAt, endsAt } = registration;
  const relative = relativeDay(dateOf(startsAt), today);
  const tint = { '--evl-tint': accentOf(event.eventId, event.eventColor) } as CSSProperties;
  const title = name ?? 'Attend the event';
  const select = () => onSelect?.(attendance.id);
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the row holds its own buttons; Enter and Space open it, like the click
    <div
      className={`od-row evl-row evl-tinted evl-registration state-${attendance.myAttendeeId ? 'mine' : 'neutral'}${selected ? ' is-selected' : ''}`}
      style={tint}
      role="listitem"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard entry to the row's click action
      tabIndex={0}
      aria-current={selected ? 'true' : undefined}
      aria-label={`${event.eventName}: ${title}, ${longDate(dateOf(startsAt))}, ${fmtRange(startsAt, endsAt)}`}
      onClick={select}
      onKeyDown={(press) => {
        if (press.target === press.currentTarget && (press.key === 'Enter' || press.key === ' ')) {
          press.preventDefault();
          select();
        }
      }}
    >
      <DateBlock instant={sameDate ? undefined : startsAt} />
      <span className="od-when">
        <b>{fmtRange(startsAt, endsAt)}</b>
        {relative && !sameDate && <small>{relative}</small>}
      </span>
      <span className="evl-what">
        <CarbonLink
          as={Link}
          to={`/events/${event.eventId}`}
          onClick={(click: React.MouseEvent) => click.stopPropagation()}
          className="evl-what__event"
        >
          <i className="evl-dot" style={{ background: accentOf(event.eventId, event.eventColor) }} aria-hidden="true" />
          {event.eventName}
        </CarbonLink>
        <b>
          {title}
          {event.invited && <InvitedTag />}
        </b>
        <small>Registration</small>
      </span>
      <span className="od-col">
        <AttendDots attendance={attendance} />
      </span>
      <span className="od-act" onClick={(click) => click.stopPropagation()} role="presentation">
        <AttendButton eventId={event.eventId} attendance={attendance} canSignup={event.canSignup} />
      </span>
    </div>
  );
}

/** Marks rows of events the viewer was invited to. */
function InvitedTag() {
  return (
    <Tag size="sm" type="purple" className="evl-inline-tag">
      Invited
    </Tag>
  );
}
