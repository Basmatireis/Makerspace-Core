import { useRef, useState } from 'react';
import { Button, TextInput } from '@carbon/react';
import { CheckmarkFilled, ErrorFilled, Locked, Unlocked } from '@carbon/icons-react';
import type { RoomAccessEntry, SupervisorRow } from '../../api/generated/models';
import { formatDate } from '../../app/dateTime';
import { DetailPanelSection } from '../../app/components/DetailPanel';
import { AccessLabel } from './StaffingParts';
import { accessConditions, accessState, accessVerdict } from './staffing';
import { focusIfLost, useRoomAccess } from './useRoomAccess';

const NOTE_LIMIT = 200;

/** Whether the person has room access right now, whether they have earned it, and the buttons to record a change. */
export function RoomAccessSection({ row, canRecord }: { row: SupervisorRow; canRecord: boolean }) {
  const [note, setNote] = useState('');
  const section = useRef<HTMLElement>(null);
  const record = useRoomAccess();
  const state = accessState(row);
  const { todo } = row.roomAccess;
  const save = (hasAccess: boolean) =>
    record.mutate(
      { rows: [row], hasAccess, note },
      {
        onSuccess: () => {
          setNote('');
          focusIfLost(section.current);
        },
      },
    );
  return (
    <section className="st-key" aria-label="Room access" ref={section} tabIndex={-1}>
      <div className="st-key__state">
        <AccessLabel row={row} />
        <strong>{accessVerdict(row)}</strong>
      </div>
      <ul className="st-conditions" aria-label="Conditions for room access">
        {accessConditions(row).map((condition) => (
          <li key={condition.id} className={condition.met ? 'is-met' : undefined}>
            {condition.met ? <CheckmarkFilled aria-label="Met" /> : <ErrorFilled aria-label="Not met" />}
            <span>{condition.label}</span>
            <span>{condition.detail}</span>
          </li>
        ))}
      </ul>
      {canRecord && (
        <>
          <TextInput
            id="staffing-access-note"
            size="md"
            labelText="Note (optional)"
            value={note}
            maxLength={NOTE_LIMIT}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="st-key__buttons">
            {state !== 'yes' && (
              <Button
                size="md"
                kind={todo === 'give' ? 'primary' : 'tertiary'}
                renderIcon={Unlocked}
                disabled={record.isPending}
                onClick={() => save(true)}
              >
                {state === 'unknown' ? 'Has access' : 'Mark as given'}
              </Button>
            )}
            {state !== 'no' && (
              <Button
                size="md"
                kind={todo === 'take' ? 'primary' : 'tertiary'}
                renderIcon={Locked}
                disabled={record.isPending}
                onClick={() => save(false)}
              >
                {state === 'unknown' ? 'No access' : 'Mark as taken away'}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function entryLabel(entry: RoomAccessEntry, before: RoomAccessEntry | undefined): string {
  if (entry.hasAccess) return before ? 'Given' : 'Has access';
  return before?.hasAccess ? 'Taken away' : 'No access';
}

/** Every recorded change, newest first, with who recorded it. */
export function RoomAccessHistory({ entries }: { entries: RoomAccessEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <DetailPanelSection title="Access history">
      <ul className="st-lines">
        {entries.map((entry, index) => (
          <li key={entry.id}>
            <span>
              {entryLabel(entry, entries[index + 1])}
              <small>{[entry.recordedBy, entry.note].filter(Boolean).join(': ')}</small>
            </span>
            <span>{formatDate(entry.recordedAt)}</span>
          </li>
        ))}
      </ul>
    </DetailPanelSection>
  );
}
