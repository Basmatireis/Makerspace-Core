import { useState, type ReactNode } from 'react';
import {
  Checkbox,
  FormLabel,
  InlineNotification,
  Modal,
  RadioButton,
  RadioButtonGroup,
  Stack,
  TextArea,
  TextInput,
} from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import type { WorkingGroupStatus, WorkingGroupTicket, WorkingGroupTicketUse } from '../../api/generated/models';
import { logMachineRepair, readMachineHours, setMachineCondition } from '../../api/generated/machines/machines';
import {
  closeWorkingGroupTicket,
  createWorkingGroupTicket,
  setWorkingGroupPlaceStatus,
} from '../../api/generated/working-groups/working-groups';
import { apiErrorCode } from '../../api/http-client';
import { DateInput } from '../../app/DateInput';
import { DecimalField } from '../../app/DecimalField';
import { decimalNumber } from '../../app/decimalInput';
import { useNotify } from '../../app/toasts';
import { taskErrorText } from '../workinggroups/useWgMutation';
import { openTicketsOf, type MachineItem } from './machineModel';
import { machineHoursOptions, useMachineMutation, useTickets } from './queries';
import { Overlay } from './Overlay';

const ERROR_TEXT: Record<string, string> = {
  machine_maintenance_running: 'Another maintenance is being done on this machine. Finish or stop it first.',
  machine_retired: 'This machine is retired.',
  assignee_not_in_group: 'This person is not in the working group of the machine.',
};

/** The message of a failed change to a machine or its maintenance. */
export function machineErrorText(error: unknown): string {
  const code = apiErrorCode(error);
  return (code && ERROR_TEXT[code]) || taskErrorText(error, 'Check the fields and your connection, then try again.');
}

/**
 * The dialog of this area. It is placed on the page body: opened from a detail panel it would otherwise stay inside
 * the panel, which has its own stacking and scrolling.
 */
export function MachineDialog({
  heading,
  label,
  size = 'sm',
  primary,
  secondary = 'Cancel',
  disabled,
  pending,
  error,
  onClose,
  onSubmit,
  children,
}: {
  heading: string;
  /** Small text above the title: the machine. */
  label?: string;
  size?: 'sm' | 'md';
  primary: string;
  secondary?: string;
  disabled?: boolean;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <Overlay>
      <Modal
        open
        size={size}
        // A node, not a string: Carbon then names the dialog by its heading instead of by the label.
        modalLabel={label ? <>{label}</> : undefined}
        aria-label={heading}
        modalHeading={heading}
        primaryButtonText={pending ? 'Saving…' : primary}
        secondaryButtonText={secondary}
        primaryButtonDisabled={pending || disabled}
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
            if (!pending && !disabled) onSubmit();
          }}
        >
          <Stack gap={6}>
            {Boolean(error) && (
              <InlineNotification
                kind="error"
                lowContrast
                hideCloseButton
                title="Not saved"
                subtitle={machineErrorText(error)}
              />
            )}
            {children}
          </Stack>
        </form>
      </Modal>
    </Overlay>
  );
}

const NOTE_LABEL = {
  limited: 'What does not work?',
  maintenance: 'What is being done?',
  out_of_order: 'What is wrong?',
};

interface StatusValues {
  status: WorkingGroupStatus;
  note: string;
  until: string;
}

/** The one place where the status of a machine or place is set. Making it usable again also closes its problems. */
export function MachineStatusDialog({
  item,
  initial,
  onClose,
}: {
  item: MachineItem;
  initial?: WorkingGroupStatus;
  onClose: () => void;
}) {
  const notify = useNotify();
  const problems = openTicketsOf(useTickets(), item.id).filter((ticket) => ticket.kind === 'problem' && ticket.inside);
  // Problems that kept it from being used are ticked to begin with; the set holds what the person changed.
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
  const isSolved = (ticket: WorkingGroupTicket) => Boolean(ticket.useStatus) !== changed.has(ticket.id);
  const { condition } = item;
  const { control, handleSubmit, watch } = useForm<StatusValues>({
    defaultValues: {
      status: initial ?? condition.status,
      note: condition.note ?? '',
      until: condition.until?.slice(0, 10) ?? '',
    },
  });
  const status = watch('status');
  const save = useMachineMutation(async (values: StatusValues) => {
    const body =
      values.status === 'ok'
        ? { status: values.status }
        : { status: values.status, note: values.note.trim() || undefined, until: values.until || undefined };
    if (values.status === 'ok') {
      for (const ticket of problems) {
        if (isSolved(ticket)) await closeWorkingGroupTicket(ticket.id, { outcome: 'done' });
      }
    }
    if (item.kind === 'place') await setWorkingGroupPlaceStatus(item.group!.id, item.id, body);
    else await setMachineCondition(item.id, body);
  });
  const submit = handleSubmit((values) =>
    save.mutate(values, {
      onSuccess: () => {
        notify({ kind: 'success', title: 'Status changed', subtitle: item.name });
        onClose();
      },
    }),
  );
  return (
    <MachineDialog
      heading="Change status"
      label={item.name}
      primary="Save"
      pending={save.isPending}
      error={save.error}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Controller
        control={control}
        name="status"
        render={({ field }) => (
          <RadioButtonGroup
            legendText="Status"
            name="mc-status"
            orientation="vertical"
            valueSelected={field.value}
            onChange={(value) => field.onChange(value)}
          >
            <RadioButton id="mc-status-ok" value="ok" labelText="Can be used" />
            <RadioButton id="mc-status-limited" value="limited" labelText="Can be used with limits" />
            <RadioButton id="mc-status-maintenance" value="maintenance" labelText="In maintenance" />
            <RadioButton id="mc-status-out" value="out_of_order" labelText="Out of order" />
          </RadioButtonGroup>
        )}
      />
      {status !== 'ok' && (
        <>
          <Controller
            control={control}
            name="note"
            rules={{ validate: (value) => value.trim().length <= 200 || 'Enter up to 200 characters.' }}
            render={({ field, fieldState }) => (
              <TextInput
                id="mc-status-note"
                labelText={NOTE_LABEL[status]}
                maxLength={200}
                invalid={Boolean(fieldState.error)}
                invalidText={fieldState.error?.message}
                {...field}
              />
            )}
          />
          <Controller
            control={control}
            name="until"
            render={({ field }) => (
              <DateInput
                id="mc-status-until"
                labelText="Back around (optional)"
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
        </>
      )}
      {status === 'ok' && problems.length > 0 && (
        <fieldset className="mc-plain">
          <FormLabel>These problems are solved</FormLabel>
          {problems.map((ticket) => (
            <Checkbox
              key={ticket.id}
              id={`mc-solved-${ticket.id}`}
              labelText={ticket.subject}
              checked={isSolved(ticket)}
              onChange={() =>
                setChanged((previous) => {
                  const next = new Set(previous);
                  if (!next.delete(ticket.id)) next.add(ticket.id);
                  return next;
                })
              }
            />
          ))}
        </fieldset>
      )}
    </MachineDialog>
  );
}

interface ReportValues {
  subject: string;
  body: string;
  use: 'ok' | WorkingGroupTicketUse;
}

/** Reports a problem: a ticket of the working group that looks after the machine, or for management without one. */
export function ReportProblemDialog({ item, onClose }: { item: MachineItem; onClose: () => void }) {
  const notify = useNotify();
  const known = openTicketsOf(useTickets(), item.id).filter((ticket) => ticket.kind === 'problem');
  const { control, handleSubmit } = useForm<ReportValues>({ defaultValues: { subject: '', body: '', use: 'ok' } });
  const report = useMachineMutation((values: ReportValues) =>
    createWorkingGroupTicket({
      ...(item.kind === 'place' ? { placeId: item.id } : { machineId: item.id }),
      kind: 'problem',
      subject: values.subject.trim(),
      body: values.body.trim() || undefined,
      useStatus: values.use === 'ok' ? undefined : values.use,
    }),
  );
  const submit = handleSubmit((values) =>
    report.mutate(values, {
      onSuccess: () => {
        notify({
          kind: 'success',
          title: 'Problem reported',
          subtitle: `${item.group?.name ?? 'Management'} will see it`,
        });
        onClose();
      },
    }),
  );
  return (
    <MachineDialog
      heading="Report a problem"
      label={item.name}
      primary="Report"
      pending={report.isPending}
      error={report.error}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      {known.length > 0 && (
        <div className="mc-known">
          <FormLabel>Already reported</FormLabel>
          <ul>
            {known.map((ticket) => (
              <li key={ticket.id}>{ticket.subject}</li>
            ))}
          </ul>
        </div>
      )}
      <Controller
        control={control}
        name="subject"
        rules={{
          validate: (value) => (value.trim() !== '' && value.trim().length <= 120) || 'Enter up to 120 characters.',
        }}
        render={({ field, fieldState }) => (
          <TextInput
            id="mc-report-subject"
            labelText="What is wrong?"
            data-modal-primary-focus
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
            id="mc-report-body"
            labelText="Details (optional)"
            rows={2}
            invalid={Boolean(fieldState.error)}
            invalidText={fieldState.error?.message}
            {...field}
          />
        )}
      />
      <Controller
        control={control}
        name="use"
        render={({ field }) => (
          <RadioButtonGroup
            legendText="Can it still be used?"
            name="mc-report-use"
            orientation="vertical"
            valueSelected={field.value}
            onChange={(value) => field.onChange(value)}
          >
            <RadioButton id="mc-report-ok" value="ok" labelText="Yes" />
            <RadioButton id="mc-report-limited" value="limited" labelText="With limits" />
            <RadioButton id="mc-report-out" value="out_of_order" labelText="No, take it out of use" />
          </RadioButtonGroup>
        )}
      />
    </MachineDialog>
  );
}

const hoursText = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
export const formatWholeHours = (hours: number) => `${hoursText.format(hours)} h`;

/** Now and then somebody types in what the counter of the machine says; from there the application goes on counting. */
export function HoursDialog({ item, onClose }: { item: MachineItem; onClose: () => void }) {
  const notify = useNotify();
  const counted = useQuery(machineHoursOptions(item.id)).data?.hours ?? 0;
  const [value, setValue] = useState('');
  const hours = decimalNumber(value);
  const valid = hours !== null && hours >= 0 && hours <= 1_000_000;
  const missed = valid ? Math.round(hours - counted) : 0;
  const save = useMachineMutation(() => readMachineHours(item.id, { hours: hours! }));
  return (
    <MachineDialog
      heading="Update the hours"
      label={item.name}
      primary="Save"
      disabled={!valid}
      pending={save.isPending}
      error={save.error}
      onClose={onClose}
      onSubmit={() =>
        save.mutate(undefined, {
          onSuccess: () => {
            notify({ kind: 'success', title: 'Hours updated', subtitle: `${item.name}: ${formatWholeHours(hours!)}` });
            onClose();
          },
        })
      }
    >
      <DecimalField
        id="mc-hours"
        data-modal-primary-focus
        labelText="Hours the machine shows now"
        helperText={`The app says ${formatWholeHours(counted)}. From now on it adds the runs to your number.`}
        invalid={value.trim() !== '' && !valid}
        invalidText="Enter the hours as a number, for example 1240."
        value={value}
        onChange={setValue}
      />
      {missed !== 0 && (
        <p className="mc-quiet">
          {formatWholeHours(Math.abs(missed))}{' '}
          {missed > 0
            ? 'more than the app counted. They also count towards the next maintenance.'
            : 'less than the app counted. The next maintenance moves back by that much.'}
        </p>
      )}
    </MachineDialog>
  );
}

/** A repair nobody planned, for the history of the machine. */
export function RepairDialog({ item, onClose }: { item: MachineItem; onClose: () => void }) {
  const notify = useNotify();
  const { control, handleSubmit } = useForm({ defaultValues: { task: '' } });
  const save = useMachineMutation((task: string) => logMachineRepair(item.id, { task }));
  const submit = handleSubmit((values) =>
    save.mutate(values.task.trim(), {
      onSuccess: () => {
        notify({ kind: 'success', title: 'Repair logged', subtitle: item.name });
        onClose();
      },
    }),
  );
  return (
    <MachineDialog
      heading="Log a repair"
      label={item.name}
      primary="Save"
      pending={save.isPending}
      error={save.error}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Controller
        control={control}
        name="task"
        rules={{
          validate: (value) => (value.trim() !== '' && value.trim().length <= 160) || 'Enter up to 160 characters.',
        }}
        render={({ field, fieldState }) => (
          <TextInput
            id="mc-repair"
            labelText="What did you do?"
            placeholder="Hotend replaced"
            data-modal-primary-focus
            invalid={Boolean(fieldState.error)}
            invalidText={fieldState.error?.message}
            {...field}
          />
        )}
      />
    </MachineDialog>
  );
}
