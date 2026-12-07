import { Button, Checkbox, DismissibleTag, InlineNotification, NumberInput, TextInput, Toggle } from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  deleteEventSession,
  deleteEventShift,
  updateEventSession,
  updateEventShift,
} from '../../../api/generated/events/events';
import type { Event, EventSession, EventShift } from '../../../api/generated/models';
import { useNotify } from '../../../app/toasts';
import { clockOf, dateOf, timeRange } from '../../opendays/model/dates';
import { FormPanel } from '../../opendays/panels/FormPanel';
import { SignupRulesEditor } from '../components/SignupRulesEditor';
import { ConfirmDialog } from '../dialogs/ConfirmDialog';
import { eventMutationMessage } from '../errors';
import { endDayOf, plural, toInstant } from '../format';
import { invalidateEvents } from '../queries';
import { positionInput, sessionBody, shiftBody } from '../requestBodies';
import { DEFAULT_RULES, rulesInput, type SignupRules } from '../rules';

/** The same clock time on the item's own day; an end before the start moves to the next day. */
function retime(item: { startsAt: string; endsAt: string }, start: string, end: string) {
  const day = dateOf(item.startsAt);
  const from = start || clockOf(item.startsAt);
  const to = end || clockOf(item.endsAt);
  return {
    startsAt: start ? toInstant(day, start) : item.startsAt,
    endsAt: end || start ? toInstant(endDayOf(day, from, to), to) : item.endsAt,
  };
}

/**
 * The side panel of select mode on the event schedule, like the Open Days bulk panel. Ticked programme items and
 * shifts are changed together; empty or unticked fields stay as they are on every item. Each item is saved on its
 * own, so a conflict on one item leaves the others changed and says which one failed.
 */
export function BulkPanel({
  event,
  sessions: allSessions,
  shifts: allShifts,
  checked,
  onUnselect,
  onSelectAll,
  onClear,
  onDone,
}: {
  event: Event;
  sessions: EventSession[];
  shifts: EventShift[];
  checked: ReadonlySet<string>;
  onUnselect: (key: string) => void;
  onSelectAll: () => void;
  onClear: () => void;
  onDone: () => void;
}) {
  const client = useQueryClient();
  const notify = useNotify();
  const sessions = allSessions.filter((session) => checked.has(`session:${session.id}`));
  const shifts = allShifts.filter((shift) => checked.has(`shift:${shift.id}`));
  const count = sessions.length + shifts.length;
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [places, setPlaces] = useState<number | null>(null);
  const [rules, setRules] = useState<SignupRules | null>(null);
  const [isPublic, setIsPublic] = useState<boolean | null>(null);
  const [hint, setHint] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const reset = () => {
    setStart('');
    setEnd('');
    setPlaces(null);
    setRules(null);
    setIsPublic(null);
  };

  const apply = useMutation({
    mutationFn: async () => {
      for (const session of sessions) {
        try {
          await updateEventSession(
            event.id,
            session.id,
            sessionBody(session, { ...retime(session, start, end), ...(isPublic === null ? {} : { isPublic }) }),
          );
        } catch (error) {
          throw new Error(`${session.name || 'Programme item'}: ${eventMutationMessage(error)}`, { cause: error });
        }
      }
      for (const shift of shifts) {
        const input = rules ? rulesInput(rules) : null;
        try {
          await updateEventShift(
            event.id,
            shift.id,
            shiftBody(shift, {
              ...retime(shift, start, end),
              requirements: shift.requirements.map((requirement) => ({
                ...positionInput(requirement),
                ...(places === null ? {} : { requiredCount: Math.max(places, requirement.filledCount, 1) }),
                ...(input
                  ? {
                      eligibilityMode: input.eligibilityMode,
                      eligibleRoleIds: input.roleIds,
                      trainingIds: input.trainingIds,
                      publicSignup: input.publicSignup,
                      isPublic: input.isPublic,
                    }
                  : {}),
              })),
            }),
          );
        } catch (error) {
          throw new Error(`${shift.name}: ${eventMutationMessage(error)}`, { cause: error });
        }
      }
    },
    onSuccess: () => {
      notify({ kind: 'success', title: `Changed ${plural(count, 'item')}` });
      reset();
    },
    onSettled: () => invalidateEvents(client),
  });
  const remove = useMutation({
    mutationFn: async () => {
      for (const session of sessions)
        await deleteEventSession(event.id, session.id, { expectedVersion: session.version });
      for (const shift of shifts) {
        try {
          await deleteEventShift(event.id, shift.id, { expectedVersion: shift.version });
        } catch (error) {
          throw new Error(`${shift.name}: ${eventMutationMessage(error)}`, { cause: error });
        }
      }
    },
    onSuccess: () => {
      notify({ kind: 'success', title: `Deleted ${plural(count, 'item')}` });
      setConfirmDelete(false);
      onClear();
    },
    onSettled: () => invalidateEvents(client),
  });
  const pending = apply.isPending || remove.isPending;
  const error = apply.error ?? remove.error;

  return (
    <FormPanel
      title={count ? `${plural(count, 'item')} selected` : 'Select items'}
      meta="Several programme items and shifts"
      formId="evl-bulk-form"
      primaryLabel={pending ? 'Saving…' : `Apply to ${plural(count, 'item')}`}
      cancelLabel="Done"
      onCancel={onDone}
      disabled={!count || pending}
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
                text={session.name || 'Programme item'}
                title={`Unselect ${session.name || 'programme item'}`}
                onClose={() => onUnselect(`session:${session.id}`)}
              />
            ))}
            {shifts.map((shift) => (
              <DismissibleTag
                key={shift.id}
                type="gray"
                size="sm"
                text={`${shift.name} ${timeRange(shift.startsAt, shift.endsAt)}`}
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
            id="evl-bulk-form"
            className="od-form"
            noValidate
            onSubmit={(submit) => {
              submit.preventDefault();
              if (!start && !end && places === null && rules === null && isPublic === null) {
                setHint('Change at least one field.');
                return;
              }
              setHint('');
              apply.mutate();
            }}
          >
            {error && (
              <InlineNotification
                kind="error"
                lowContrast
                hideCloseButton
                title="Not every item was changed"
                subtitle={error.message}
              />
            )}
            <p className="od-hint">Empty fields stay as they are on every selected item.</p>
            <div className="od-form__2">
              <TextInput
                id="evl-bulk-start"
                type="time"
                step={900}
                labelText="Start"
                value={start}
                onChange={(change) => setStart(change.target.value)}
              />
              <TextInput
                id="evl-bulk-end"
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
                    id="evl-bulk-places-on"
                    labelText="Change places per position"
                    checked={places !== null}
                    onChange={(_change, { checked: on }) => setPlaces(on ? 2 : null)}
                  />
                  {places !== null && (
                    <NumberInput
                      id="evl-bulk-places"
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
                    id="evl-bulk-rules-on"
                    labelText="Change who can help"
                    checked={rules !== null}
                    onChange={(_change, { checked: on }) => setRules(on ? DEFAULT_RULES : null)}
                  />
                  {rules !== null && (
                    <SignupRulesEditor id="evl-bulk-rules" variant="compact" value={rules} onChange={setRules} />
                  )}
                </div>
              </>
            )}
            {sessions.length > 0 && (
              <div className="od-bulk__field">
                <Checkbox
                  id="evl-bulk-public-on"
                  labelText="Change visibility on the public page"
                  checked={isPublic !== null}
                  onChange={(_change, { checked: on }) => setIsPublic(on ? true : null)}
                />
                {isPublic !== null && (
                  <Toggle
                    id="evl-bulk-public"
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
              <Button kind="danger--ghost" size="sm" disabled={pending} onClick={() => setConfirmDelete(true)}>
                Delete {plural(count, 'item')}
              </Button>
            </div>
          </form>
          {confirmDelete && (
            <ConfirmDialog
              heading={`Delete ${plural(count, 'item')}`}
              label={event.name}
              confirmText="Delete"
              fate="permanent"
              danger
              pending={remove.isPending}
              error={remove.isError ? remove.error.message : undefined}
              onClose={() => setConfirmDelete(false)}
              onConfirm={() => remove.mutate()}
            >
              <p>
                The selected programme items and shifts are removed. Shifts that ever had an assignment cannot be
                deleted; cancel them instead.
              </p>
            </ConfirmDialog>
          )}
        </>
      )}
    </FormPanel>
  );
}
