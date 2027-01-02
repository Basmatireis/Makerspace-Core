import { useState, type Ref } from 'react';
import { Button, TextInput } from '@carbon/react';
import { CalendarAdd, CheckmarkFilled, ErrorFilled, Locked, Unlocked } from '@carbon/icons-react';
import type { RoomAccessEntry, SupervisorRow } from '../../api/generated/models';
import { formatDate } from '../../app/dateTime';
import { AccessIcon, DayPips } from './StaffingParts';
import { accessConditions, accessLabel, accessState, accessVerdict, daysProgressText } from './staffing';
import { useFocusOnOpen, useRoomAccess } from './useRoomAccess';

const NOTE_LIMIT = 200;

/** Whether the person has room access right now, and how far they are with their open days. */
export function AccessBlock({ row, ref }: { row: SupervisorRow; ref?: Ref<HTMLElement> }) {
  const { since } = row.roomAccess;
  return (
    <section className="inv-stock" aria-label="Room access" ref={ref} tabIndex={-1}>
      <p>
        <b>{accessLabel(row)}</b>
        <span className={`st-access--${accessState(row)}`}>
          <AccessIcon row={row} />
          {since && `since ${formatDate(since)}`}
        </span>
      </p>
      {row.membership !== 'visitor' && (row.excused ? <span className="st-pips" /> : <DayPips row={row} />)}
      <p className="inv-note">
        {accessVerdict(row)}
        <span>{daysProgressText(row)}</span>
      </p>
    </section>
  );
}

/** What can be done for the person. The button that settles what is waiting stands out. */
export function PanelActions({
  row,
  canRecord,
  canAssign,
  onChoose,
}: {
  row: SupervisorRow;
  canRecord: boolean;
  canAssign: boolean;
  onChoose: (action: 'given' | 'taken' | 'assign') => void;
}) {
  const state = accessState(row);
  const { todo } = row.roomAccess;
  const actions = [
    canRecord &&
      state !== 'yes' && {
        id: 'given' as const,
        label: state === 'unknown' ? 'Has access' : 'Mark as given',
        icon: Unlocked,
        urgent: todo === 'give',
      },
    canRecord &&
      state !== 'no' && {
        id: 'taken' as const,
        label: state === 'unknown' ? 'No access' : 'Mark as taken away',
        icon: Locked,
        urgent: todo === 'take',
      },
    canAssign && {
      id: 'assign' as const,
      label: 'Assign',
      icon: CalendarAdd,
      urgent: todo === 'none' && row.missing > 0,
    },
  ].filter((action) => action !== false);
  if (actions.length === 0) return null;
  return (
    <div className="inv-acts">
      {actions.map((action) => (
        <Button
          key={action.id}
          size="md"
          kind={action.urgent ? 'primary' : 'tertiary'}
          renderIcon={action.icon}
          onClick={() => onChoose(action.id)}
        >
          {action.label}
        </Button>
      ))}
    </div>
  );
}

/** Records that access was given or taken away, with an optional note. */
export function AccessForm({
  row,
  hasAccess,
  onClose,
}: {
  row: SupervisorRow;
  hasAccess: boolean;
  onClose: () => void;
}) {
  const [note, setNote] = useState('');
  const field = useFocusOnOpen();
  const record = useRoomAccess();
  const known = accessState(row) !== 'unknown';
  const title = known
    ? `Room access ${hasAccess ? 'given' : 'taken away'}`
    : `${hasAccess ? 'Has' : 'Has no'} room access right now`;
  return (
    <form
      className="inv-book"
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        record.mutate({ rows: [row], hasAccess, note }, { onSuccess: onClose });
      }}
    >
      <h3>{title}</h3>
      <TextInput
        id="staffing-access-note"
        size="md"
        ref={field}
        autoComplete="off"
        labelText="Note (optional)"
        value={note}
        maxLength={NOTE_LIMIT}
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="inv-book__two">
        <Button kind="secondary" size="md" disabled={record.isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="md" disabled={record.isPending}>
          {record.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </form>
  );
}

function entryLabel(entry: RoomAccessEntry, before: RoomAccessEntry | undefined): string {
  if (entry.hasAccess) return before ? 'Given' : 'Has access';
  return before?.hasAccess ? 'Taken away' : 'No access';
}

/** What the person needs for room access, and every recorded change, newest first, with who recorded it. */
export function AccessTab({ row, history }: { row: SupervisorRow; history: RoomAccessEntry[] }) {
  return (
    <>
      <ul className="st-conditions" aria-label="Conditions for room access">
        {accessConditions(row).map((condition) => (
          <li key={condition.id} className={condition.met ? 'is-met' : undefined}>
            {condition.met ? <CheckmarkFilled aria-label="Met" /> : <ErrorFilled aria-label="Not met" />}
            <span>{condition.label}</span>
            <span>{condition.detail}</span>
          </li>
        ))}
      </ul>
      {history.length > 0 && (
        <>
          <h3>Access history</h3>
          <ul className="st-lines">
            {history.map((entry, index) => (
              <li key={entry.id}>
                <span>
                  {entryLabel(entry, history[index + 1])}
                  <small>{[entry.recordedBy, entry.note].filter(Boolean).join(': ')}</small>
                </span>
                <span>{formatDate(entry.recordedAt)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
