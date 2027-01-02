import type { ReactNode } from 'react';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import {
  Button,
  IconButton,
  InlineNotification,
  Modal,
  RadioButton,
  RadioButtonGroup,
  Select,
  SelectItem,
  Stack,
  TextArea,
  TextInput,
} from '@carbon/react';
import { Add, ArrowDown, ArrowUp, TrashCan } from '@carbon/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  WorkingGroup,
  WorkingGroupPerson,
  WorkingGroupSummary,
  WorkingGroupTicketKind,
  WorkingGroupTicketUse,
} from '../../api/generated/models';
import {
  closeWorkingGroupTicket,
  createWorkingGroupTicket,
  createWorkingGroupTodo,
  planWorkingGroupTicket,
  setWorkingGroupColumns,
} from '../../api/generated/working-groups/working-groups';
import { apiErrorCode } from '../../api/http-client';
import { DateInput } from '../../app/DateInput';
import { useNotify } from '../../app/toasts';
import { useCurrentUser } from '../auth/auth';
import { machineLogbookKeys } from '../machinelogbook/queries';
import { MakerspaceAssigneePicker } from './MakerspaceAssigneePicker';
import { MemberPicker } from './MemberPicker';
import { workingGroupOptions } from './queries';
import { MAKERSPACE, REPEAT_CHOICES, addDays, firstName, todayOn, type Task } from './taskModel';
import { taskErrorText, useWgMutation } from './useWgMutation';

function DialogShell({
  heading,
  label,
  size = 'sm',
  primary,
  pending,
  failed,
  failedTitle,
  onClose,
  onSubmit,
  children,
}: {
  heading: string;
  /** Small text above the title: the working group. */
  label?: string;
  size?: 'sm' | 'md';
  primary: string;
  pending: boolean;
  failed?: string;
  failedTitle?: string;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      open
      size={size}
      // A node, not a string: Carbon then names the dialog by `aria-label` (its heading) instead of by the label.
      modalLabel={label ? <>{label}</> : undefined}
      aria-label={heading}
      modalHeading={heading}
      primaryButtonText={pending ? 'Saving…' : primary}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={pending}
      preventCloseOnClickOutside
      shouldSubmitOnEnter={false}
      onRequestClose={() => {
        if (!pending) onClose();
      }}
      onRequestSubmit={onSubmit}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <Stack gap={6}>
          {failed && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title={failedTitle ?? 'Not saved'}
              subtitle={failed}
            />
          )}
          {children}
        </Stack>
      </form>
    </Modal>
  );
}

const CHECK_FIELDS = 'Check the fields and your connection, then try again.';

// ---------------------------------------------------------------------------------------------------------------
// Write a ticket
// ---------------------------------------------------------------------------------------------------------------

interface TicketValues {
  groupId: string;
  machineId: string;
  kind: WorkingGroupTicketKind;
  subject: string;
  body: string;
  useStatus: '' | WorkingGroupTicketUse;
}

export function WriteTicketDialog({
  groups,
  initialGroupId,
  onClose,
}: {
  groups: readonly WorkingGroupSummary[];
  initialGroupId: string;
  onClose: () => void;
}) {
  const notify = useNotify();
  const { control, handleSubmit, register, setValue, watch } = useForm<TicketValues>({
    defaultValues: {
      groupId: initialGroupId || groups[0]?.id || '',
      machineId: '',
      kind: 'problem',
      subject: '',
      body: '',
      useStatus: '',
    },
  });
  const groupId = watch('groupId');
  const detail = useQuery({ ...workingGroupOptions(groupId), enabled: groupId !== '' });
  const places = detail.data?.places ?? [];
  const about = watch('machineId');
  const kind = watch('kind');
  // Only a problem can keep something from being used, and only something that has a status.
  const asksForUse = kind === 'problem' && about !== '';
  const client = useQueryClient();
  const create = useWgMutation((values: TicketValues) => {
    const isPlace = places.some((place) => place.id === values.machineId);
    return createWorkingGroupTicket({
      groupId: values.groupId,
      machineId: (!isPlace && values.machineId) || undefined,
      placeId: isPlace ? values.machineId : undefined,
      kind: values.kind,
      subject: values.subject.trim(),
      body: values.body.trim() || undefined,
      useStatus: (asksForUse && values.useStatus) || undefined,
      // The report may have changed the status that the machine pages show.
    }).finally(() => client.invalidateQueries({ queryKey: machineLogbookKeys.all }));
  });
  const submit = handleSubmit((values) =>
    create.mutate(values, {
      onSuccess: () => {
        notify({ kind: 'success', title: 'Ticket sent' });
        onClose();
      },
    }),
  );
  return (
    <DialogShell
      heading="Write a ticket"
      label={groups.length === 1 ? groups[0].name : undefined}
      size="md"
      primary="Send"
      pending={create.isPending}
      failed={create.isError ? taskErrorText(create.error, CHECK_FIELDS) : undefined}
      failedTitle="Ticket not sent"
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <div className="wg-grid2">
        {groups.length > 1 && (
          <Select
            id="wg-ticket-group"
            labelText="Working group"
            {...register('groupId', {
              onChange: () => setValue('machineId', ''),
            })}
          >
            {groups.map((group) => (
              <SelectItem key={group.id} value={group.id} text={group.name} />
            ))}
          </Select>
        )}
        <Select id="wg-ticket-machine" labelText="Machine or place" {...register('machineId')}>
          <SelectItem value="" text="In general" />
          {[...(detail.data?.machines ?? []), ...places].map((item) => (
            <SelectItem key={item.id} value={item.id} text={item.name} />
          ))}
        </Select>
      </div>
      <Controller
        control={control}
        name="kind"
        render={({ field }) => (
          <RadioButtonGroup
            legendText="What is it?"
            name="wg-ticket-kind"
            valueSelected={field.value}
            onChange={(value) => field.onChange(value)}
          >
            <RadioButton id="wg-kind-problem" labelText="Problem" value="problem" />
            <RadioButton id="wg-kind-request" labelText="Request" value="request" />
            <RadioButton id="wg-kind-question" labelText="Question" value="question" />
          </RadioButtonGroup>
        )}
      />
      <Controller
        control={control}
        name="subject"
        rules={{
          validate: (value) => (value.trim() !== '' && value.trim().length <= 120) || 'Enter up to 120 characters.',
        }}
        render={({ field, fieldState }) => (
          <TextInput
            id="wg-ticket-subject"
            labelText="In one sentence"
            invalid={Boolean(fieldState.error)}
            invalidText={fieldState.error?.message}
            {...field}
          />
        )}
      />
      <Controller
        control={control}
        name="body"
        rules={{ maxLength: { value: 2000, message: 'Enter up to 2000 characters.' } }}
        render={({ field, fieldState }) => (
          <TextArea
            id="wg-ticket-body"
            labelText="Details"
            rows={3}
            invalid={Boolean(fieldState.error)}
            invalidText={fieldState.error?.message}
            {...field}
          />
        )}
      />
      {asksForUse && (
        <Controller
          control={control}
          name="useStatus"
          render={({ field }) => (
            <RadioButtonGroup
              legendText="Can it still be used?"
              name="wg-ticket-use"
              valueSelected={field.value}
              onChange={(value) => field.onChange(value)}
            >
              <RadioButton id="wg-use-yes" labelText="Yes" value="" />
              <RadioButton id="wg-use-limited" labelText="With limits" value="limited" />
              <RadioButton id="wg-use-no" labelText="No" value="out_of_order" />
            </RadioButtonGroup>
          )}
        />
      )}
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// New to-do
// ---------------------------------------------------------------------------------------------------------------

interface TodoValues {
  scope: string;
  title: string;
  assignee: WorkingGroupPerson | null;
  dueOn: string;
  repeat: string;
}

/** A new to-do for the whole makerspace or for one of the groups; `initialScope` is a group id or `MAKERSPACE`. */
export function NewTodoDialog({
  groups,
  initialScope,
  onClose,
}: {
  groups: readonly WorkingGroupSummary[];
  initialScope: string;
  onClose: () => void;
}) {
  const notify = useNotify();
  const { control, handleSubmit, register, setValue, watch } = useForm<TodoValues>({
    defaultValues: {
      scope: initialScope,
      title: '',
      assignee: null,
      dueOn: initialScope === MAKERSPACE ? '' : addDays(todayOn(), 7),
      repeat: '',
    },
  });
  const scope = watch('scope');
  const general = scope === MAKERSPACE;
  const detail = useQuery({ ...workingGroupOptions(scope), enabled: !general });
  const members = detail.data?.members ?? [];
  const create = useWgMutation((values: TodoValues) =>
    createWorkingGroupTodo({
      groupId: values.scope === MAKERSPACE ? undefined : values.scope,
      title: values.title.trim(),
      assigneePersonId: values.assignee?.personId,
      dueOn: values.dueOn || undefined,
      repeatEveryDays: values.repeat ? Number(values.repeat) : undefined,
    }),
  );
  const submit = handleSubmit((values) =>
    create.mutate(values, {
      onSuccess: () => {
        notify({ kind: 'success', title: 'To-do added' });
        onClose();
      },
    }),
  );
  return (
    <DialogShell
      heading="New to-do"
      size="md"
      primary="Add"
      pending={create.isPending}
      failed={create.isError ? taskErrorText(create.error, CHECK_FIELDS) : undefined}
      failedTitle="To-do not added"
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      {groups.length > 0 && (
        <Select
          id="wg-todo-group"
          labelText="For"
          {...register('scope', {
            onChange: (event) => {
              setValue('assignee', null);
              setValue('dueOn', event.target.value === MAKERSPACE ? '' : addDays(todayOn(), 7));
            },
          })}
        >
          <SelectItem value={MAKERSPACE} text="Makerspace (the whole team)" />
          {groups.map((group) => (
            <SelectItem key={group.id} value={group.id} text={group.name} />
          ))}
        </Select>
      )}
      <Controller
        control={control}
        name="title"
        rules={{
          validate: (value) => (value.trim() !== '' && value.trim().length <= 160) || 'Enter up to 160 characters.',
        }}
        render={({ field, fieldState }) => (
          <TextInput
            id="wg-todo-title"
            labelText="What needs doing"
            invalid={Boolean(fieldState.error)}
            invalidText={fieldState.error?.message}
            {...field}
          />
        )}
      />
      <div className="wg-grid2">
        <Controller
          control={control}
          name="assignee"
          render={({ field }) =>
            general ? (
              <MakerspaceAssigneePicker
                id="wg-todo-who"
                titleText="Who"
                value={field.value}
                onChange={field.onChange}
              />
            ) : (
              <MemberPicker
                id="wg-todo-who"
                titleText="Who"
                members={members}
                value={field.value?.personId ?? ''}
                onChange={(id) => field.onChange(members.find((member) => member.personId === id) ?? null)}
              />
            )
          }
        />
        <Controller
          control={control}
          name="dueOn"
          rules={{ validate: (value) => value !== '' || (general && !watch('repeat')) || 'Choose a date.' }}
          render={({ field, fieldState }) => (
            <DateInput
              id="wg-todo-due"
              labelText={general && !watch('repeat') ? 'Due (optional)' : 'Due'}
              value={field.value}
              onChange={field.onChange}
              invalid={Boolean(fieldState.error)}
              invalidText={fieldState.error?.message}
            />
          )}
        />
      </div>
      <Select id="wg-todo-repeat" labelText="Repeats" {...register('repeat')}>
        <SelectItem value="" text="Does not repeat" />
        {REPEAT_CHOICES.map((choice) => (
          <SelectItem key={choice.days} value={String(choice.days)} text={choice.label} />
        ))}
      </Select>
      {general && (
        <p className="wg-muted">
          The whole team sees it here, and visitors on the PC screens, so leave out names. A repeating one comes back
          two days before it is due.
        </p>
      )}
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Plan it
// ---------------------------------------------------------------------------------------------------------------

interface PlanValues {
  assigneePersonId: string;
  dueOn: string;
  columnId: string;
}

export function PlanDialog({
  task,
  columnId,
  me,
  onClose,
}: {
  task: Task;
  columnId?: string;
  me: string;
  onClose: () => void;
}) {
  const detail = useQuery({ ...workingGroupOptions(task.groupId ?? ''), enabled: Boolean(task.groupId) });
  if (task.groupId && !detail.data) return null;
  return <PlanForm task={task} group={detail.data} columnId={columnId} me={me} onClose={onClose} />;
}

function PlanForm({
  task,
  group,
  columnId,
  me,
  onClose,
}: {
  task: Task;
  /** Absent when no group looks after the machine; management then plans it for themselves. */
  group?: WorkingGroup;
  columnId?: string;
  me: string;
  onClose: () => void;
}) {
  const notify = useNotify();
  const { person } = useCurrentUser();
  const myself = { personId: me, displayName: `${person.firstName} ${person.lastName}` };
  const members = group?.members ?? [myself];
  const member = members.some((candidate) => candidate.personId === me);
  const { control, handleSubmit, register } = useForm<PlanValues>({
    defaultValues: {
      assigneePersonId: member ? me : (group?.lead?.personId ?? ''),
      dueOn: addDays(todayOn(), 7),
      columnId: columnId ?? group?.columns[0]?.id ?? '',
    },
  });
  const plan = useWgMutation((values: PlanValues) =>
    planWorkingGroupTicket(task.id, {
      columnId: values.columnId || undefined,
      assigneePersonId: values.assigneePersonId || undefined,
      dueOn: values.dueOn || undefined,
    }),
  );
  const submit = handleSubmit((values) =>
    plan.mutate(values, {
      onSuccess: () => {
        notify({ kind: 'success', title: 'Ticket planned', subtitle: task.title });
        onClose();
      },
    }),
  );
  return (
    <DialogShell
      heading="Plan it"
      label={group?.name ?? 'No working group'}
      size="md"
      primary="Plan it"
      pending={plan.isPending}
      failed={
        plan.isError ? taskErrorText(plan.error, 'It could not be planned. Reload the page and try again.') : undefined
      }
      failedTitle="Not planned"
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <div className="wg-grid2">
        <Controller
          control={control}
          name="assigneePersonId"
          render={({ field }) => (
            <MemberPicker
              id="wg-plan-who"
              titleText="Who"
              members={members}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <Controller
          control={control}
          name="dueOn"
          render={({ field }) => (
            <DateInput id="wg-plan-due" labelText="Due" value={field.value} onChange={field.onChange} />
          )}
        />
      </div>
      {group && (
        <Select id="wg-plan-column" labelText="Column" {...register('columnId')}>
          {group.columns.map((column) => (
            <SelectItem key={column.id} value={column.id} text={column.name} />
          ))}
        </Select>
      )}
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Answer and close
// ---------------------------------------------------------------------------------------------------------------

type Ending = 'answered' | 'done' | 'declined';
interface CloseValues {
  ending: Ending;
  answer: string;
}

export function CloseTicketDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const notify = useNotify();
  const { control, handleSubmit, watch } = useForm<CloseValues>({ defaultValues: { ending: 'answered', answer: '' } });
  const declined = watch('ending') === 'declined';
  const close = useWgMutation((values: CloseValues) =>
    closeWorkingGroupTicket(task.id, {
      outcome: values.ending === 'declined' ? 'declined' : 'done',
      answer: values.answer.trim() || undefined,
    }),
  );
  const submit = handleSubmit((values) =>
    close.mutate(values, {
      onSuccess: () => {
        notify({ kind: 'success', title: 'Ticket closed', subtitle: task.title });
        onClose();
      },
    }),
  );
  return (
    <DialogShell
      heading="Answer and close"
      primary="Close the ticket"
      pending={close.isPending}
      failed={
        close.isError ? taskErrorText(close.error, 'It could not be closed. Reload the page and try again.') : undefined
      }
      failedTitle="Not closed"
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Controller
        control={control}
        name="ending"
        render={({ field }) => (
          <RadioButtonGroup
            legendText="How does it end?"
            name="wg-close-ending"
            valueSelected={field.value}
            onChange={(value) => field.onChange(value)}
          >
            <RadioButton id="wg-end-answered" labelText="Answered" value="answered" />
            <RadioButton id="wg-end-done" labelText="Already done" value="done" />
            <RadioButton id="wg-end-declined" labelText="Declined" value="declined" />
          </RadioButtonGroup>
        )}
      />
      <Controller
        control={control}
        name="answer"
        rules={{
          validate: (value) =>
            (!declined || value.trim() !== '') && value.trim().length <= 2000
              ? true
              : declined && value.trim() === ''
                ? 'Write an answer when you decline.'
                : 'Enter up to 2000 characters.',
        }}
        render={({ field, fieldState }) => (
          <TextArea
            id="wg-close-answer"
            labelText={`Answer for ${firstName(task.author)}`}
            helperText="Posted as a comment."
            rows={3}
            invalid={Boolean(fieldState.error)}
            invalidText={fieldState.error?.message}
            {...field}
          />
        )}
      />
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Edit columns
// ---------------------------------------------------------------------------------------------------------------

interface ColumnValues {
  columns: { colId?: string; name: string }[];
}

export function EditColumnsDialog({ groupId, onClose }: { groupId: string; onClose: () => void }) {
  const detail = useQuery(workingGroupOptions(groupId));
  if (!detail.data) return null;
  return <ColumnsForm group={detail.data} onClose={onClose} />;
}

function ColumnsForm({ group, onClose }: { group: WorkingGroup; onClose: () => void }) {
  const notify = useNotify();
  const { control, handleSubmit } = useForm<ColumnValues>({
    defaultValues: { columns: group.columns.map((column) => ({ colId: column.id, name: column.name })) },
  });
  const { fields, append, remove, move } = useFieldArray({ control, name: 'columns' });
  const save = useWgMutation((values: ColumnValues) =>
    setWorkingGroupColumns(group.id, {
      columns: values.columns.map((column) => ({ id: column.colId, name: column.name.trim() })),
    }),
  );
  const submit = handleSubmit((values) =>
    save.mutate(values, {
      onSuccess: () => {
        notify({ kind: 'success', title: 'Columns saved' });
        onClose();
      },
    }),
  );
  const nameTaken = apiErrorCode(save.error) === 'working_group_column_exists';
  return (
    <DialogShell
      heading="Edit columns"
      primary="Save"
      pending={save.isPending}
      failed={
        save.isError
          ? nameTaken
            ? 'Two columns have the same name.'
            : taskErrorText(save.error, CHECK_FIELDS)
          : undefined
      }
      failedTitle="Columns not saved"
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <p className="wg-muted">Inbox and Done are fixed.</p>
      <ol className="wg-colform">
        {fields.map((field, index) => (
          <li key={field.id} className="wg-colform__row">
            <Controller
              control={control}
              name={`columns.${index}.name`}
              rules={{
                validate: (value) => (value.trim() !== '' && value.trim().length <= 40) || 'Enter up to 40 characters.',
              }}
              render={({ field: input, fieldState }) => (
                <TextInput
                  id={`wg-colname-${field.id}`}
                  labelText={`Column ${index + 1}`}
                  hideLabel
                  invalid={Boolean(fieldState.error)}
                  invalidText={fieldState.error?.message}
                  {...input}
                />
              )}
            />
            <IconButton
              kind="ghost"
              size="md"
              label="Move up"
              disabled={index === 0}
              onClick={() => move(index, index - 1)}
            >
              <ArrowUp />
            </IconButton>
            <IconButton
              kind="ghost"
              size="md"
              label="Move down"
              disabled={index === fields.length - 1}
              onClick={() => move(index, index + 1)}
            >
              <ArrowDown />
            </IconButton>
            <IconButton
              kind="ghost"
              size="md"
              label="Remove column"
              disabled={fields.length <= 1}
              onClick={() => remove(index)}
            >
              <TrashCan />
            </IconButton>
          </li>
        ))}
      </ol>
      <div>
        <Button
          kind="tertiary"
          size="md"
          renderIcon={Add}
          disabled={fields.length >= 20}
          onClick={() => append({ name: '' })}
        >
          Add a column
        </Button>
      </div>
    </DialogShell>
  );
}
