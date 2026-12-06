import { Button, Checkbox, DismissibleTag, NumberInput, TextInput, Toggle } from '@carbon/react';
import { useState } from 'react';
import { dateOf } from '../../opendays/model/dates';
import { FormPanel } from '../../opendays/panels/FormPanel';
import { toInstant } from '../format';
import { MEMBERS, type Policy, type ProtoEvent } from './model';
import { shiftTime } from './parts';
import { PolicyEditor } from './policy';
import { useNotify } from '../../../app/toasts';
import { usePrototype } from './store';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** The same clock time on the item's own day. */
const atTime = (instant: string, time: string) => toInstant(dateOf(instant), time);

/**
 * PROTOTYPE: the side panel of select mode on the event schedule, like the Open Days bulk panel. Ticked programme
 * items and shifts are changed together; empty or unticked fields stay as they are on every item.
 */
export function BulkPanel({
  event,
  checked,
  onUnselect,
  onSelectAll,
  onClear,
  onDone,
}: {
  event: ProtoEvent;
  checked: ReadonlySet<string>;
  onUnselect: (key: string) => void;
  onSelectAll: () => void;
  onClear: () => void;
  onDone: () => void;
}) {
  const { updateEvent } = usePrototype();
  const notify = useNotify();
  const sessions = event.sessions.filter((session) => checked.has(`session:${session.id}`));
  const shifts = event.shifts.filter((shift) => checked.has(`shift:${shift.id}`));
  const count = sessions.length + shifts.length;
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [places, setPlaces] = useState<number | null>(null);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [isPublic, setIsPublic] = useState<boolean | null>(null);
  const [hint, setHint] = useState('');

  const reset = () => {
    setStart('');
    setEnd('');
    setPlaces(null);
    setPolicy(null);
    setIsPublic(null);
  };
  const apply = () => {
    if (!start && !end && places === null && policy === null && isPublic === null) {
      setHint('Change at least one field.');
      return;
    }
    setHint('');
    const times = <T extends { startsAt: string; endsAt: string }>(item: T): T => ({
      ...item,
      ...(start ? { startsAt: atTime(item.startsAt, start) } : {}),
      ...(end ? { endsAt: atTime(item.startsAt, end) } : {}),
    });
    updateEvent(event.id, (current) => ({
      ...current,
      sessions: current.sessions.map((session) =>
        checked.has(`session:${session.id}`)
          ? { ...times(session), ...(isPublic === null ? {} : { isPublic }) }
          : session,
      ),
      shifts: current.shifts.map((shift) =>
        checked.has(`shift:${shift.id}`)
          ? {
              ...times(shift),
              positions: shift.positions.map((position) => ({
                ...position,
                ...(places === null ? {} : { required: Math.max(places, position.helpers.length) }),
                ...(policy === null ? {} : { policy }),
              })),
            }
          : shift,
      ),
    }));
    notify({ kind: 'success', title: `Changed ${plural(count, 'item')}` });
    reset();
  };
  const remove = () => {
    updateEvent(event.id, (current) => ({
      ...current,
      sessions: current.sessions.filter((session) => !checked.has(`session:${session.id}`)),
      shifts: current.shifts.filter((shift) => !checked.has(`shift:${shift.id}`)),
    }));
    notify({ kind: 'success', title: `Deleted ${plural(count, 'item')}` });
    onClear();
  };

  return (
    <FormPanel
      title={count ? `${plural(count, 'item')} selected` : 'Select items'}
      meta="Several programme items and shifts"
      formId="evp-bulk-form"
      primaryLabel={`Apply to ${plural(count, 'item')}`}
      cancelLabel="Done"
      onCancel={onDone}
      disabled={!count}
    >
      {!count ? (
        <>
          <p className="od-hint">Tick programme items and shifts in the schedule, then change them together here.</p>
          <div>
            <Button kind="ghost" size="sm" onClick={onSelectAll}>
              Select all
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="od-chips">
            {sessions.map((session) => (
              <DismissibleTag
                key={session.id}
                type="cool-gray"
                size="sm"
                text={session.name}
                title={`Unselect ${session.name}`}
                onClose={() => onUnselect(`session:${session.id}`)}
              />
            ))}
            {shifts.map((shift) => (
              <DismissibleTag
                key={shift.id}
                type="gray"
                size="sm"
                text={`${shift.name} ${shiftTime(shift)}`}
                title={`Unselect ${shift.name}`}
                onClose={() => onUnselect(`shift:${shift.id}`)}
              />
            ))}
          </div>
          <div className="od-inline-actions">
            <Button kind="ghost" size="sm" onClick={onSelectAll}>
              Select all
            </Button>
            <Button kind="ghost" size="sm" onClick={onClear}>
              Clear selection
            </Button>
          </div>
          <form
            id="evp-bulk-form"
            className="od-form"
            noValidate
            onSubmit={(submit) => {
              submit.preventDefault();
              apply();
            }}
          >
            <p className="od-hint">Empty fields stay as they are on every selected item.</p>
            <div className="od-form__2">
              <TextInput
                id="evp-bulk-start"
                type="time"
                step={900}
                labelText="Start"
                value={start}
                onChange={(change) => setStart(change.target.value)}
              />
              <TextInput
                id="evp-bulk-end"
                type="time"
                step={900}
                labelText="End"
                value={end}
                onChange={(change) => setEnd(change.target.value)}
              />
            </div>
            {shifts.length > 0 && (
              <>
                <div className="od-bulk__field">
                  <Checkbox
                    id="evp-bulk-places-on"
                    labelText="Change places per position"
                    checked={places !== null}
                    onChange={(_change, { checked: on }) => setPlaces(on ? 2 : null)}
                  />
                  {places !== null && (
                    <NumberInput
                      id="evp-bulk-places"
                      label="Places per position"
                      helperText="Never fewer than the helpers already signed up."
                      min={1}
                      value={places}
                      onChange={(_change, { value }) => setPlaces(Math.max(1, Number(value) || 1))}
                    />
                  )}
                </div>
                <div className="od-bulk__field">
                  <Checkbox
                    id="evp-bulk-policy-on"
                    labelText="Change who can help"
                    checked={policy !== null}
                    onChange={(_change, { checked: on }) => setPolicy(on ? MEMBERS : null)}
                  />
                  {policy !== null && (
                    <PolicyEditor id="evp-bulk-policy" variant="compact" value={policy} onChange={setPolicy} />
                  )}
                </div>
              </>
            )}
            {sessions.length > 0 && (
              <div className="od-bulk__field">
                <Checkbox
                  id="evp-bulk-public-on"
                  labelText="Change visibility on the public page"
                  checked={isPublic !== null}
                  onChange={(_change, { checked: on }) => setIsPublic(on ? true : null)}
                />
                {isPublic !== null && (
                  <Toggle
                    id="evp-bulk-public"
                    labelText="Programme items on the public page"
                    hideLabel
                    labelA="Hidden from visitors"
                    labelB="Shown to visitors"
                    toggled={isPublic}
                    onToggle={setIsPublic}
                  />
                )}
              </div>
            )}
            {hint && <p className="od-hint">{hint}</p>}
            <div>
              <Button kind="danger--ghost" size="sm" onClick={remove}>
                Delete {plural(count, 'item')}
              </Button>
            </div>
          </form>
        </>
      )}
    </FormPanel>
  );
}
