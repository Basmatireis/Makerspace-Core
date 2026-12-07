/**
 * PROTOTYPE: the edit dialogs. They follow the real event dialogs (Edit details, Add shift, Add session, tasks,
 * public page) and write into the prototype's in-memory store. Fields the real API has but the prototype does not
 * use (signup window, banner, files) are left out or noted.
 */
import { Add, TrashCan } from '@carbon/icons-react';
import {
  Button,
  Checkbox,
  ComboBox,
  ContentSwitcher,
  Dropdown,
  IconButton,
  InlineNotification,
  Modal,
  NumberInput,
  RadioButton,
  RadioButtonGroup,
  Stack,
  Switch,
  TextArea,
  TextInput,
  Toggle,
} from '@carbon/react';
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { timeInAppTimeZone } from '../../../app/dateTime';
import { DateInput } from '../../../app/DateInput';
import { useNotify } from '../../../app/toasts';
import { dateOf } from '../../opendays/model/dates';
import { toInstant } from '../format';
import {
  ASSIGNABLE,
  ME,
  MEMBERS,
  VERIFIED,
  newId,
  type Attendance,
  type EventStatus,
  type Position,
  type ProtoEvent,
  type Session,
  type Shift,
  type Task,
} from './model';
import { PolicyEditor } from './policy';
import { usePrototype } from './store';

/** Dialogs open from side panels too; on document.body the overlay covers those as well. */
const onTop = (node: ReactNode) => createPortal(node, document.body);

const PEOPLE = [ME, ...ASSIGNABLE].map((person) => person.name);
const ACCENTS = ['#8a3ffc', '#0f62fe', '#009d9a', '#198038', '#da1e28', '#ee538b', '#ff832b', '#6f6f6f'];
const STATUSES: { id: EventStatus; label: string; hint: string }[] = [
  { id: 'draft', label: 'Draft', hint: 'Only organizers see it. Nobody can sign up.' },
  { id: 'confirmed', label: 'Confirmed', hint: 'Members see it and can sign up for shifts.' },
  { id: 'completed', label: 'Completed', hint: 'It took place. Moves to Past, no more signups.' },
  { id: 'cancelled', label: 'Cancelled', hint: 'Everyone signed up is told. Moves to Past.' },
];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const today = () => dateOf(new Date());

function TimeFields({
  id,
  day,
  from,
  to,
  setDay,
  setFrom,
  setTo,
  tried,
}: {
  id: string;
  day: string;
  from: string;
  to: string;
  setDay: (value: string) => void;
  setFrom: (value: string) => void;
  setTo: (value: string) => void;
  tried: boolean;
}) {
  return (
    <div className="evp-form-row">
      <DateInput
        id={`${id}-day`}
        labelText="Day"
        value={day}
        onChange={setDay}
        invalid={tried && !day}
        invalidText="Choose a day."
      />
      <TextInput
        id={`${id}-from`}
        labelText="Start (24-hour)"
        placeholder="hh:mm"
        value={from}
        onChange={(change) => setFrom(change.target.value)}
        invalid={tried && !TIME.test(from)}
        invalidText="Use HH:MM."
      />
      <TextInput
        id={`${id}-to`}
        labelText="End (24-hour)"
        placeholder="hh:mm"
        value={to}
        onChange={(change) => setTo(change.target.value)}
        invalid={tried && (!TIME.test(to) || to <= from)}
        invalidText="The end must be after the start."
      />
    </div>
  );
}

/** Registrations for a programme item or a shift: on/off and places; who may register is set in its attendee list. */
function RegistrationFields({
  id,
  what,
  on,
  capacity,
  setOn,
  setCapacity,
}: {
  id: string;
  what: string;
  on: boolean;
  capacity: number;
  setOn: (on: boolean) => void;
  setCapacity: (capacity: number) => void;
}) {
  return (
    <div className="evp-form-row evp-form-row--2">
      <Checkbox
        id={`${id}-reg`}
        labelText={`People register for this ${what}`}
        helperText="For example a workshop or a guided tour. Who may register is set in its attendee list."
        checked={on}
        onChange={(_change, { checked }) => setOn(checked)}
      />
      {on && (
        <NumberInput
          id={`${id}-cap`}
          label="Places"
          helperText="0 means no limit."
          min={0}
          value={capacity}
          onChange={(_change, { value }) => setCapacity(Math.max(0, Number(value) || 0))}
        />
      )}
    </div>
  );
}

const withRegistration = (current: Attendance | null | undefined, on: boolean, capacity: number): Attendance | null =>
  on ? { ...(current ?? { policy: VERIFIED, attendees: [] }), capacity: capacity > 0 ? capacity : null } : null;

const timesValid = (day: string, from: string, to: string) =>
  Boolean(day) && TIME.test(from) && TIME.test(to) && to > from;

/** Edit details, or create an event when `event` is null. */
export function EventDetailsModal({ event, onClose }: { event: ProtoEvent | null; onClose: () => void }) {
  const { updateEvent, createEvent } = usePrototype();
  const navigate = useNavigate();
  const notify = useNotify();
  const [name, setName] = useState(event?.name ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [location, setLocation] = useState(event?.location ?? '');
  const [owner, setOwner] = useState<string | null>(event?.owner ?? ME.name);
  const [accent, setAccent] = useState(event?.accent ?? ACCENTS[0]);
  const [status, setStatus] = useState<EventStatus>(event?.status ?? 'draft');
  const [tried, setTried] = useState(false);
  const save = () => {
    setTried(true);
    if (!name.trim()) return;
    const fields = { name: name.trim(), description, location, owner: owner ?? '', accent, status };
    if (event) {
      updateEvent(event.id, (current) => ({ ...current, ...fields }));
      notify({ kind: 'success', title: 'Details saved' });
    } else {
      const created: ProtoEvent = {
        id: newId('event'),
        ...fields,
        publicLive: false,
        publicTitle: '',
        publicDescription: '',
        sessions: [],
        shifts: [],
        tasks: [],
        attendance: null,
      };
      createEvent(created);
      notify({ kind: 'success', title: `Created: ${created.name}`, subtitle: 'Add the programme and shifts next.' });
      void navigate(`/events/prototype/${created.id}`);
    }
    onClose();
  };
  return onTop(
    <Modal
      open
      size="md"
      modalHeading={event ? 'Edit details' : 'Create event'}
      primaryButtonText={event ? 'Save' : 'Create event'}
      secondaryButtonText="Cancel"
      onRequestClose={onClose}
      onRequestSubmit={save}
    >
      <Stack gap={6}>
        <TextInput
          id="evp-ed-name"
          labelText="Internal name"
          helperText="What the team calls it. The public page has its own title."
          value={name}
          onChange={(change) => setName(change.target.value)}
          invalid={tried && !name.trim()}
          invalidText="Enter a name."
          data-modal-primary-focus
        />
        <TextArea
          id="evp-ed-desc"
          labelText="Internal description"
          helperText="For helpers: what happens, what to bring, whom to ask."
          rows={3}
          value={description}
          onChange={(change) => setDescription(change.target.value)}
        />
        <div className="evp-form-row evp-form-row--2">
          <TextInput
            id="evp-ed-loc"
            labelText="Internal location"
            value={location}
            onChange={(change) => setLocation(change.target.value)}
          />
          <ComboBox<string>
            id="evp-ed-owner"
            titleText="Owner"
            helperText="Gets the task reminders and is the contact."
            items={PEOPLE}
            selectedItem={owner}
            itemToString={(item) => item ?? ''}
            onChange={({ selectedItem }) => setOwner(selectedItem ?? null)}
          />
        </div>
        <fieldset className="evp-swatches">
          <legend className="cds--label">Colour in lists and calendars</legend>
          {ACCENTS.map((item) => (
            <button
              key={item}
              type="button"
              className={`evp-swatch${item === accent ? ' is-selected' : ''}`}
              style={{ background: item }}
              aria-label={`Colour ${item}`}
              aria-pressed={item === accent}
              onClick={() => setAccent(item)}
            />
          ))}
        </fieldset>
        <RadioButtonGroup
          legendText="Status"
          name="evp-ed-status"
          orientation="vertical"
          valueSelected={status}
          onChange={(value) => setStatus(value as EventStatus)}
        >
          {STATUSES.filter((item) => event || item.id === 'draft' || item.id === 'confirmed').map((item) => (
            <RadioButton
              key={item.id}
              id={`evp-ed-status-${item.id}`}
              value={item.id}
              labelText={
                <span className="evp-radio">
                  {item.label}
                  <small>{item.hint}</small>
                </span>
              }
            />
          ))}
        </RadioButtonGroup>
      </Stack>
    </Modal>,
  );
}

type PositionDraft = Position;

/** Add or edit a shift with its positions: places, who can sign up and required trainings per position. */
export function ShiftModal({
  event,
  shift,
  onClose,
  kindSwitch,
}: {
  event: ProtoEvent;
  shift: Shift | null;
  onClose: () => void;
  kindSwitch?: ReactNode;
}) {
  const { updateEvent } = usePrototype();
  const notify = useNotify();
  const [name, setName] = useState(shift?.name ?? '');
  const [description, setDescription] = useState(shift?.description ?? '');
  const [sessionId, setSessionId] = useState<string | undefined>(shift?.sessionId);
  const [day, setDay] = useState(
    shift ? dateOf(shift.startsAt) : (event.sessions[0] && dateOf(event.sessions[0].startsAt)) || today(),
  );
  const [from, setFrom] = useState(shift ? timeInAppTimeZone(shift.startsAt) : '');
  const [to, setTo] = useState(shift ? timeInAppTimeZone(shift.endsAt) : '');
  const [registers, setRegisters] = useState(Boolean(shift?.attendance));
  const [capacity, setCapacity] = useState(shift?.attendance?.capacity ?? 15);
  const [positions, setPositions] = useState<PositionDraft[]>(
    shift?.positions ?? [{ id: newId('pos'), name: '', required: 1, helpers: [], policy: MEMBERS }],
  );
  const [tried, setTried] = useState(false);
  const setPosition = (index: number, change: Partial<PositionDraft>) =>
    setPositions((current) => current.map((item, at) => (at === index ? { ...item, ...change } : item)));
  const pickSession = (id: string | undefined) => {
    setSessionId(id);
    const session = event.sessions.find((item) => item.id === id);
    if (session) {
      setDay(dateOf(session.startsAt));
      setFrom(timeInAppTimeZone(session.startsAt));
      setTo(timeInAppTimeZone(session.endsAt));
      if (!name) setName(session.name);
    }
  };
  const valid =
    name.trim() && timesValid(day, from, to) && positions.length > 0 && positions.every((item) => item.name.trim());
  const save = () => {
    setTried(true);
    if (!valid) return;
    const next: Shift = {
      id: shift?.id ?? newId('shift'),
      eventId: event.id,
      sessionId,
      name: name.trim(),
      description: description || undefined,
      startsAt: toInstant(day, from),
      endsAt: toInstant(day, to),
      positions: positions.map((item) => ({ ...item, name: item.name.trim() })),
      attendance: withRegistration(shift?.attendance, registers, capacity),
    };
    updateEvent(event.id, (current) => ({
      ...current,
      shifts: shift ? current.shifts.map((item) => (item.id === shift.id ? next : item)) : [...current.shifts, next],
    }));
    notify({ kind: 'success', title: shift ? 'Shift saved' : `Added: ${next.name}` });
    onClose();
  };
  const remove = () => {
    if (!shift) return;
    updateEvent(event.id, (current) => ({ ...current, shifts: current.shifts.filter((item) => item.id !== shift.id) }));
    notify({ kind: 'info', title: `Deleted: ${shift.name}` });
    onClose();
  };
  const sessionItems = [
    { id: undefined, label: 'None (setup, teardown, …)' },
    ...event.sessions.map((item) => ({ id: item.id, label: item.name })),
  ];
  const staffed = shift?.positions.some((item) => item.helpers.length > 0);
  return onTop(
    <Modal
      open
      size="lg"
      modalHeading={kindSwitch ? 'Add to schedule' : shift ? 'Edit shift' : 'Add shift'}
      primaryButtonText={shift ? 'Save shift' : 'Add shift'}
      secondaryButtonText="Cancel"
      onRequestClose={onClose}
      onRequestSubmit={save}
    >
      <Stack gap={6}>
        {kindSwitch}
        <div className="evp-form-row evp-form-row--2">
          <TextInput
            id="evp-sh-name"
            labelText="Name"
            value={name}
            onChange={(change) => setName(change.target.value)}
            invalid={tried && !name.trim()}
            invalidText="Enter a name."
          />
          <Dropdown<(typeof sessionItems)[number]>
            id="evp-sh-session"
            titleText="Linked session"
            label="None"
            helperText="Picking one fills day and time."
            items={sessionItems}
            itemToString={(item) => item?.label ?? ''}
            selectedItem={sessionItems.find((item) => item.id === sessionId) ?? sessionItems[0]}
            onChange={({ selectedItem }) => pickSession(selectedItem?.id)}
          />
        </div>
        <TimeFields
          id="evp-sh"
          day={day}
          from={from}
          to={to}
          setDay={setDay}
          setFrom={setFrom}
          setTo={setTo}
          tried={tried}
        />
        <TextArea
          id="evp-sh-desc"
          labelText="Description (optional)"
          helperText="Shown to helpers in the shift panel."
          rows={2}
          value={description}
          onChange={(change) => setDescription(change.target.value)}
        />
        <RegistrationFields
          id="evp-sh"
          what="shift"
          on={registers}
          capacity={capacity}
          setOn={setRegisters}
          setCapacity={setCapacity}
        />
        <section className="evp-positions" aria-label="Positions">
          <h3 className="evp-h3">Positions</h3>
          <p className="ev-secondary">
            Each position has its own places, who can sign up and the trainings people need.
          </p>
          {positions.map((item, index) => (
            <div key={item.id} className="evp-position-edit">
              <div className="evp-position-edit__head">
                <TextInput
                  id={`evp-pos-name-${item.id}`}
                  labelText={`Name of position ${index + 1}`}
                  size="sm"
                  value={item.name}
                  onChange={(change) => setPosition(index, { name: change.target.value })}
                  invalid={tried && !item.name.trim()}
                  invalidText="Enter a name."
                />
                <NumberInput
                  id={`evp-pos-n-${item.id}`}
                  label="Places"
                  size="sm"
                  min={Math.max(1, item.helpers.length)}
                  max={1000}
                  value={item.required}
                  helperText={item.helpers.length ? `${item.helpers.length} filled` : undefined}
                  onChange={(_change, { value }) => setPosition(index, { required: Math.max(1, Number(value) || 1) })}
                />
                <IconButton
                  kind="ghost"
                  size="sm"
                  align="top-end"
                  label={item.helpers.length ? 'Has helpers and cannot be removed' : 'Remove position'}
                  disabled={item.helpers.length > 0 || positions.length === 1}
                  onClick={() => setPositions((current) => current.filter((_, at) => at !== index))}
                >
                  <TrashCan />
                </IconButton>
              </div>
              <PolicyEditor
                id={`evp-pos-policy-${item.id}`}
                variant="compact"
                value={item.policy}
                onChange={(policy) => setPosition(index, { policy })}
              />
            </div>
          ))}
          <Button
            kind="ghost"
            size="sm"
            renderIcon={Add}
            onClick={() =>
              setPositions((current) => [
                ...current,
                { id: newId('pos'), name: '', required: 1, helpers: [], policy: MEMBERS },
              ])
            }
          >
            Add position
          </Button>
        </section>
        {shift && (
          <div className="evp-danger-row">
            <Button kind="danger--ghost" size="sm" renderIcon={TrashCan} disabled={staffed} onClick={remove}>
              Delete shift
            </Button>
            {staffed && <span className="ev-secondary">Remove the helpers first, or cancel the shift instead.</span>}
          </div>
        )}
      </Stack>
    </Modal>,
  );
}

/** Add or edit a programme item (session). */
export function SessionModal({
  event,
  session,
  onClose,
  kindSwitch,
}: {
  event: ProtoEvent;
  session: Session | null;
  onClose: () => void;
  kindSwitch?: ReactNode;
}) {
  const { updateEvent } = usePrototype();
  const notify = useNotify();
  const [name, setName] = useState(session?.name ?? '');
  const [description, setDescription] = useState(session?.description ?? '');
  const [location, setLocation] = useState(session?.location ?? event.location);
  const [isPublic, setIsPublic] = useState(session?.isPublic !== false);
  const [registers, setRegisters] = useState(Boolean(session?.attendance));
  const [capacity, setCapacity] = useState(session?.attendance?.capacity ?? 20);
  const [day, setDay] = useState(
    session ? dateOf(session.startsAt) : (event.sessions[0] && dateOf(event.sessions[0].startsAt)) || today(),
  );
  const [from, setFrom] = useState(session ? timeInAppTimeZone(session.startsAt) : '');
  const [to, setTo] = useState(session ? timeInAppTimeZone(session.endsAt) : '');
  const [tried, setTried] = useState(false);
  const save = () => {
    setTried(true);
    if (!timesValid(day, from, to)) return;
    const next: Session = {
      id: session?.id ?? newId('session'),
      name: name.trim() || event.name,
      description: description || undefined,
      location,
      isPublic,
      startsAt: toInstant(day, from),
      endsAt: toInstant(day, to),
      attendance: withRegistration(session?.attendance, registers, capacity),
    };
    updateEvent(event.id, (current) => ({
      ...current,
      sessions: (session
        ? current.sessions.map((item) => (item.id === session.id ? next : item))
        : [...current.sessions, next]
      ).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    }));
    notify({ kind: 'success', title: session ? 'Programme item saved' : `Added: ${next.name}` });
    onClose();
  };
  const linked = session ? event.shifts.filter((item) => item.sessionId === session.id).length : 0;
  const remove = () => {
    if (!session) return;
    updateEvent(event.id, (current) => ({
      ...current,
      sessions: current.sessions.filter((item) => item.id !== session.id),
      shifts: current.shifts.map((item) => (item.sessionId === session.id ? { ...item, sessionId: undefined } : item)),
    }));
    notify({ kind: 'info', title: `Deleted: ${session.name}` });
    onClose();
  };
  return onTop(
    <Modal
      open
      size={kindSwitch ? 'lg' : 'md'}
      modalHeading={kindSwitch ? 'Add to schedule' : session ? 'Edit programme item' : 'Add programme item'}
      primaryButtonText={session ? 'Save' : 'Add programme item'}
      secondaryButtonText="Cancel"
      onRequestClose={onClose}
      onRequestSubmit={save}
    >
      <Stack gap={6}>
        {kindSwitch}
        <TextInput
          id="evp-se-name"
          labelText="Name (optional)"
          helperText="Without a name, the event name is shown."
          value={name}
          onChange={(change) => setName(change.target.value)}
        />
        <TimeFields
          id="evp-se"
          day={day}
          from={from}
          to={to}
          setDay={setDay}
          setFrom={setFrom}
          setTo={setTo}
          tried={tried}
        />
        <TextInput
          id="evp-se-loc"
          labelText="Location"
          value={location}
          onChange={(change) => setLocation(change.target.value)}
        />
        <TextArea
          id="evp-se-desc"
          labelText="Description (optional)"
          rows={2}
          value={description}
          onChange={(change) => setDescription(change.target.value)}
        />
        <Checkbox
          id="evp-se-public"
          labelText="Show on the public page"
          helperText={isPublic ? 'Visitors see it in the programme.' : 'Internal, for example setup or teardown.'}
          checked={isPublic}
          onChange={(_change, { checked }) => setIsPublic(checked)}
        />
        <RegistrationFields
          id="evp-se"
          what="programme item"
          on={registers}
          capacity={capacity}
          setOn={setRegisters}
          setCapacity={setCapacity}
        />
        {session && (
          <div className="evp-danger-row">
            <Button kind="danger--ghost" size="sm" renderIcon={TrashCan} onClick={remove}>
              Delete programme item
            </Button>
            {linked > 0 && (
              <span className="ev-secondary">
                {linked} linked {linked === 1 ? 'shift stays' : 'shifts stay'}, without a session.
              </span>
            )}
          </div>
        )}
      </Stack>
    </Modal>,
  );
}

/** The public page texts and whether it is live. */
export function PublicPageModal({ event, onClose }: { event: ProtoEvent; onClose: () => void }) {
  const { updateEvent } = usePrototype();
  const notify = useNotify();
  const [title, setTitle] = useState(event.publicTitle || event.name);
  const [description, setDescription] = useState(event.publicDescription);
  const [live, setLive] = useState(event.publicLive);
  const [tried, setTried] = useState(false);
  const missing = live && (!title.trim() || !description.trim());
  const save = () => {
    setTried(true);
    if (missing) return;
    updateEvent(event.id, (current) => ({
      ...current,
      publicTitle: title.trim(),
      publicDescription: description,
      publicLive: live,
    }));
    notify({ kind: 'success', title: live ? 'Public page saved and live' : 'Public page saved' });
    onClose();
  };
  return onTop(
    <Modal
      open
      size="md"
      modalHeading="Edit public page"
      primaryButtonText="Save"
      secondaryButtonText="Cancel"
      onRequestClose={onClose}
      onRequestSubmit={save}
    >
      <Stack gap={6}>
        <TextInput
          id="evp-pp-title"
          labelText="Public title"
          value={title}
          onChange={(change) => setTitle(change.target.value)}
          invalid={tried && live && !title.trim()}
          invalidText="A live page needs a title."
        />
        <TextArea
          id="evp-pp-desc"
          labelText="Public description"
          helperText="What visitors read first. Who it is for, what to bring, whether it costs anything."
          rows={5}
          value={description}
          onChange={(change) => setDescription(change.target.value)}
          invalid={tried && live && !description.trim()}
          invalidText="A live page needs a description."
        />
        <p className="ev-secondary">
          Banner image and downloadable files work as on the current public page tab; the prototype leaves them out.
        </p>
        <Toggle id="evp-pp-live" labelText="Public page" labelA="Off" labelB="Live" toggled={live} onToggle={setLive} />
        {live && event.status !== 'confirmed' && (
          <InlineNotification
            kind="info"
            lowContrast
            hideCloseButton
            title="Visible once the event is confirmed"
            subtitle="Until then the link shows that the event is being planned."
          />
        )}
      </Stack>
    </Modal>,
  );
}

/** Add or edit a task. */
export function TaskModal({ event, task, onClose }: { event: ProtoEvent; task: Task | null; onClose: () => void }) {
  const { updateEvent } = usePrototype();
  const notify = useNotify();
  const [title, setTitle] = useState(task?.title ?? '');
  const [dueOn, setDueOn] = useState(task?.dueOn ?? '');
  const [assignee, setAssignee] = useState<string | null>(task?.assignee ?? null);
  const [done, setDone] = useState(task?.done ?? false);
  const [tried, setTried] = useState(false);
  const save = () => {
    setTried(true);
    if (!title.trim()) return;
    const next: Task = {
      id: task?.id ?? newId('task'),
      title: title.trim(),
      dueOn: dueOn || '9999-12-31',
      assignee: assignee ?? undefined,
      done,
    };
    updateEvent(event.id, (current) => ({
      ...current,
      tasks: task ? current.tasks.map((item) => (item.id === task.id ? next : item)) : [...current.tasks, next],
    }));
    notify({ kind: 'success', title: task ? 'Task saved' : `Added: ${next.title}` });
    onClose();
  };
  const remove = () => {
    if (!task) return;
    updateEvent(event.id, (current) => ({ ...current, tasks: current.tasks.filter((item) => item.id !== task.id) }));
    notify({ kind: 'info', title: `Deleted: ${task.title}` });
    onClose();
  };
  return onTop(
    <Modal
      open
      size="sm"
      modalHeading={task ? 'Edit task' : 'Add task'}
      primaryButtonText={task ? 'Save' : 'Add task'}
      secondaryButtonText="Cancel"
      onRequestClose={onClose}
      onRequestSubmit={save}
    >
      <Stack gap={6}>
        <TextInput
          id="evp-tk-title"
          labelText="Title"
          value={title}
          onChange={(change) => setTitle(change.target.value)}
          invalid={tried && !title.trim()}
          invalidText="Enter a title."
        />
        <DateInput
          id="evp-tk-due"
          labelText="Due date (optional)"
          value={dueOn === '9999-12-31' ? '' : dueOn}
          onChange={setDueOn}
        />
        <ComboBox<string>
          id="evp-tk-who"
          titleText="Assignee"
          helperText="Gets a reminder before the due date."
          items={PEOPLE}
          selectedItem={assignee}
          itemToString={(item) => item ?? ''}
          onChange={({ selectedItem }) => setAssignee(selectedItem ?? null)}
        />
        {task && (
          <Checkbox
            id="evp-tk-done"
            labelText="Done"
            checked={done}
            onChange={(_change, { checked }) => setDone(checked)}
          />
        )}
        {task && (
          <div className="evp-danger-row">
            <Button kind="danger--ghost" size="sm" renderIcon={TrashCan} onClick={remove}>
              Delete task
            </Button>
          </div>
        )}
      </Stack>
    </Modal>,
  );
}

/** Renders the shift dialog that a shift panel asked for (the panel closes first, so the dialog is not under it). */
export function ShiftEditHost() {
  const { events, editingShift, setEditingShift } = usePrototype();
  if (!editingShift) return null;
  const event = events.find((item) => item.shifts.some((shift) => shift.id === editingShift));
  const shift = event?.shifts.find((item) => item.id === editingShift);
  if (!event || !shift) return null;
  return <ShiftModal key={shift.id} event={event} shift={shift} onClose={() => setEditingShift(null)} />;
}

/** One "Add" dialog for the schedule: a switch at the top picks programme item or shift. */
export function AddScheduleModal({ event, onClose }: { event: ProtoEvent; onClose: () => void }) {
  const [kind, setKind] = useState<'session' | 'shift'>('session');
  const kindSwitch = (
    <ContentSwitcher
      size="lg"
      selectedIndex={kind === 'session' ? 0 : 1}
      onChange={(change) => setKind(change.name === 'shift' ? 'shift' : 'session')}
      aria-label="What to add"
    >
      <Switch name="session" text="Programme item" />
      <Switch name="shift" text="Shift" />
    </ContentSwitcher>
  );
  return kind === 'session' ? (
    <SessionModal event={event} session={null} onClose={onClose} kindSwitch={kindSwitch} />
  ) : (
    <ShiftModal event={event} shift={null} onClose={onClose} kindSwitch={kindSwitch} />
  );
}
