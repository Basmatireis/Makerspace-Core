import { useState } from 'react';
import { Button, Checkbox, FormLabel, Select, SelectItem, TextArea, TextInput, Toggle } from '@carbon/react';
import { TrashCan } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm, type Control, type FieldPath } from 'react-hook-form';
import type { MaintenancePlan } from '../../api/generated/models';
import {
  createMaintenancePlans,
  deleteMaintenancePlan,
  finishMaintenance,
  startMaintenance,
  stopMaintenance,
  updateMaintenancePlan,
} from '../../api/generated/machines/machines';
import { createWorkingGroupTicket } from '../../api/generated/working-groups/working-groups';
import { DecimalField } from '../../app/DecimalField';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { formatDate } from '../../app/dateTime';
import { useNotify } from '../../app/toasts';
import { useCurrentUser } from '../auth/auth';
import { machinesQuery } from '../machinelogbook/queries';
import { workingGroupStatusOptions } from '../workinggroups/queries';
import { MachineDialog, machineErrorText } from './MachineDialogs';
import { everyText } from './machineModel';
import { useGroupMembers, useMachineMutation, useMachineRights, usePlans } from './queries';

/** Doing a maintenance: tick off the steps, note what was found, done. The next one counts from now. */
export function DoMaintenanceDialog({ plan: opened, onClose }: { plan: MaintenancePlan; onClose: () => void }) {
  const notify = useNotify();
  const { readGroups } = useMachineRights();
  // Starting and stopping happen while the dialog is open, so it reads the plan as it is now.
  const plan = usePlans().find((entry) => entry.id === opened.id) ?? opened;
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const [note, setNote] = useState('');
  const [hasFound, setHasFound] = useState(false);
  const [found, setFound] = useState('');
  const working = useMachineMutation((start: boolean) =>
    start ? startMaintenance(plan.id) : stopMaintenance(plan.id),
  );
  const missing = plan.steps.length - ticked.size;
  const finish = useMachineMutation(async () => {
    const steps = missing > 0 && ticked.size > 0 ? `${ticked.size} of ${plan.steps.length} steps` : '';
    await finishMaintenance(plan.id, { note: [note.trim(), steps].filter(Boolean).join(', ') || undefined });
    // The maintenance is recorded by now; a ticket that fails must not make the person record it twice.
    if (!hasFound || !found.trim()) return true;
    try {
      await createWorkingGroupTicket({ machineId: plan.machineId, kind: 'problem', subject: found.trim() });
      return true;
    } catch {
      return false;
    }
  });
  const last = plan.records.find((record) => record.kind === 'maintenance');
  const running = Boolean(plan.working);
  return (
    <MachineDialog
      heading={plan.task}
      label={plan.machineName}
      primary="Done"
      secondary={running ? 'Continue later' : 'Cancel'}
      disabled={note.trim().length > 900 || (hasFound && found.trim().length > 120)}
      pending={finish.isPending}
      error={finish.error ?? working.error}
      onClose={onClose}
      onSubmit={() =>
        finish.mutate(undefined, {
          onSuccess: (reported) => {
            notify({
              kind: 'success',
              title: 'Maintenance done',
              subtitle: `Next: ${everyText(plan).toLowerCase()}`,
            });
            if (!reported)
              notify({
                kind: 'error',
                title: 'Problem not reported',
                subtitle: 'The maintenance is saved. Report the problem on the machine.',
              });
            onClose();
          },
        })
      }
    >
      <dl className="mc-facts">
        {plan.minutes !== undefined && (
          <>
            <dt>Takes</dt>
            <dd>About {plan.minutes} min</dd>
          </>
        )}
        {plan.part && (
          <>
            <dt>You need</dt>
            <dd>{plan.part}</dd>
          </>
        )}
        <dt>Last time</dt>
        <dd>
          {last
            ? [formatDate(last.at), last.person?.displayName, last.note].filter(Boolean).join(', ')
            : 'Never recorded'}
        </dd>
      </dl>
      {(plan.blocksUse || running) && (
        <div className="mc-between">
          <span>
            {running
              ? plan.blocksUse
                ? 'The machine is in maintenance.'
                : 'Somebody is working on it.'
              : 'Take the machine out of use while you work on it?'}
          </span>
          <Button size="sm" kind="tertiary" disabled={working.isPending} onClick={() => working.mutate(!running)}>
            {running ? (plan.blocksUse ? 'Release it' : 'Stop') : 'Start'}
          </Button>
        </div>
      )}
      {plan.steps.length > 0 && (
        <fieldset className="mc-plain">
          <FormLabel>Steps</FormLabel>
          {plan.steps.map((step, index) => (
            <Checkbox
              key={`${index}-${step}`}
              id={`mc-step-${index}`}
              labelText={step}
              checked={ticked.has(index)}
              onChange={(_, { checked }) =>
                setTicked((previous) => {
                  const next = new Set(previous);
                  if (checked) next.add(index);
                  else next.delete(index);
                  return next;
                })
              }
            />
          ))}
        </fieldset>
      )}
      <TextInput
        id="mc-do-note"
        labelText="Note (optional)"
        maxLength={900}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      {readGroups && (
        <Checkbox
          id="mc-do-found"
          labelText="I found a problem"
          checked={hasFound}
          onChange={(_, { checked }) => setHasFound(checked)}
        />
      )}
      {hasFound && (
        <TextInput
          id="mc-do-problem"
          labelText="What is wrong?"
          maxLength={120}
          value={found}
          onChange={(event) => setFound(event.target.value)}
        />
      )}
    </MachineDialog>
  );
}

interface PlanValues {
  machineId: string;
  others: string[];
  task: string;
  everyDays: string;
  everyRunHours: string;
  everyRuns: string;
  steps: string;
  assigneePersonId: string;
  part: string;
  minutes: string;
  aheadDays: string;
  blocksUse: boolean;
}

const whole = (value: string, min: number, max: number) =>
  value.trim() === '' ||
  (/^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max) ||
  `Enter a whole number from ${min} to ${max.toLocaleString('en')}.`;
const toNumber = (value: string) => (value.trim() ? Number(value) : undefined);
const toText = (value: number | undefined) => (value === undefined ? '' : String(value));

function WholeField({
  control,
  name,
  label,
  min = 1,
  max,
  validate,
}: {
  control: Control<PlanValues>;
  name: FieldPath<PlanValues> & ('everyDays' | 'everyRunHours' | 'everyRuns' | 'minutes' | 'aheadDays');
  label: string;
  min?: number;
  max: number;
  validate?: (value: string, values: PlanValues) => true | string;
}) {
  return (
    <Controller
      control={control}
      name={name}
      rules={{
        validate: (value, values) => {
          const fits = whole(value, min, max);
          return fits === true && validate ? validate(value, values) : fits;
        },
      }}
      render={({ field, fieldState }) => (
        <DecimalField
          id={`mc-plan-${name}`}
          labelText={label}
          integer
          invalid={Boolean(fieldState.error)}
          invalidText={fieldState.error?.message}
          value={field.value}
          onChange={field.onChange}
          onBlur={field.onBlur}
        />
      )}
    />
  );
}

/** The machines the caller may plan a maintenance for. */
function usePlannableMachines() {
  const { manageMachines, manageGroups, readGroups } = useMachineRights();
  const machines = useQuery(machinesQuery({ pageSize: 100 }));
  const status = useQuery({ ...workingGroupStatusOptions, enabled: readGroups });
  const allowed = new Set((status.data?.items ?? []).filter((item) => item.canChange).map((item) => item.id));
  return (machines.data?.items ?? [])
    .filter((machine) => machine.status !== 'retired')
    .filter((machine) => manageMachines || manageGroups || allowed.has(machine.id));
}

export function PlanDialog({
  plan,
  machineId,
  onClose,
}: {
  /** The plan to change; without it a new one. */
  plan?: MaintenancePlan;
  /** The machine of a new plan. */
  machineId?: string;
  onClose: () => void;
}) {
  const notify = useNotify();
  const me = useCurrentUser().person;
  const machines = usePlannableMachines();
  const [deleting, setDeleting] = useState(false);
  const { control, handleSubmit, register, setValue, watch, formState } = useForm<PlanValues>({
    defaultValues: {
      machineId: plan?.machineId ?? machineId ?? '',
      others: [],
      task: plan?.task ?? '',
      everyDays: plan ? toText(plan.everyDays) : '90',
      everyRunHours: toText(plan?.everyRunHours),
      everyRuns: toText(plan?.everyRuns),
      steps: plan?.steps.join('\n') ?? '',
      assigneePersonId: plan?.assignee?.personId ?? '',
      part: plan?.part ?? '',
      minutes: toText(plan ? plan.minutes : 15),
      aheadDays: String(plan?.aheadDays ?? 7),
      blocksUse: plan?.blocksUse ?? true,
    },
  });
  const chosenId = watch('machineId');
  const others = watch('others');
  const chosen = machines.find((machine) => machine.id === chosenId);
  const groupId = plan?.workingGroup?.id ?? chosen?.workingGroup?.id;
  const same = machines.filter((machine) => machine.id !== chosenId && machine.process.id === chosen?.process.id);
  const people = new Map(useGroupMembers(groupId).map((member) => [member.personId, member.displayName]));
  // The caller may always take it on, also from outside the group; a current assignee stays in the list.
  people.set(me.id, `${me.firstName} ${me.lastName}`);
  if (plan?.assignee) people.set(plan.assignee.personId, plan.assignee.displayName);

  const save = useMachineMutation<PlanValues>((values) => {
    const content = {
      task: values.task.trim(),
      everyDays: toNumber(values.everyDays),
      everyRunHours: toNumber(values.everyRunHours),
      everyRuns: toNumber(values.everyRuns),
      steps: stepsOf(values.steps),
      minutes: toNumber(values.minutes),
      part: values.part.trim() || undefined,
      blocksUse: values.blocksUse,
      aheadDays: toNumber(values.aheadDays) ?? 0,
      assigneePersonId: values.assigneePersonId || undefined,
    };
    return plan
      ? updateMaintenancePlan(plan.id, { ...content, expectedVersion: plan.version })
      : createMaintenancePlans({ ...content, machineIds: [values.machineId, ...values.others] });
  });
  const remove = useMachineMutation(() => deleteMaintenancePlan(plan!.id));
  const submit = handleSubmit((values) =>
    save.mutate(values, {
      onSuccess: () => {
        notify({ kind: 'success', title: 'Plan saved' });
        onClose();
      },
    }),
  );
  if (plan && deleting) {
    return (
      <DestructiveActionDialog
        open
        title="Delete this plan?"
        fate="permanent"
        confirmLabel="Delete plan"
        pending={remove.isPending}
        error={remove.isError ? machineErrorText(remove.error) : undefined}
        onClose={() => setDeleting(false)}
        onConfirm={() =>
          remove.mutate(undefined, {
            onSuccess: () => {
              notify({ kind: 'success', title: 'Plan deleted' });
              onClose();
            },
          })
        }
      >
        <p>
          “{plan.task}” of {plan.machineName} will no longer fall due. What was done so far stays in the history of the
          machine.
        </p>
      </DestructiveActionDialog>
    );
  }
  return (
    <MachineDialog
      heading={plan ? 'Edit plan' : 'New maintenance plan'}
      label={plan?.machineName}
      size="md"
      primary="Save"
      pending={save.isPending}
      error={save.error}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <div className={plan ? undefined : 'mc-two'}>
        {!plan && (
          <Select
            id="mc-plan-machine"
            labelText="Machine"
            invalid={Boolean(formState.errors.machineId)}
            invalidText={formState.errors.machineId?.message}
            {...register('machineId', {
              required: 'Choose a machine.',
              onChange: () => {
                setValue('others', []);
                setValue('assigneePersonId', '');
              },
            })}
          >
            <SelectItem value="" text="Choose" />
            {machines.map((machine) => (
              <SelectItem key={machine.id} value={machine.id} text={machine.name} />
            ))}
          </Select>
        )}
        <Controller
          control={control}
          name="task"
          rules={{
            validate: (value) => (value.trim() !== '' && value.trim().length <= 160) || 'Enter up to 160 characters.',
          }}
          render={({ field, fieldState }) => (
            <TextInput
              id="mc-plan-task"
              labelText="What has to be done?"
              invalid={Boolean(fieldState.error)}
              invalidText={fieldState.error?.message}
              {...field}
            />
          )}
        />
      </div>
      {!plan && same.length > 0 && (
        <fieldset className="mc-inline">
          <FormLabel>Same plan for</FormLabel>
          {same.map((machine) => (
            <Checkbox
              key={machine.id}
              id={`mc-same-${machine.id}`}
              labelText={machine.name}
              checked={others.includes(machine.id)}
              onChange={(_, { checked }) =>
                setValue('others', checked ? [...others, machine.id] : others.filter((id) => id !== machine.id))
              }
            />
          ))}
        </fieldset>
      )}
      <fieldset className="mc-plain">
        <FormLabel>Due after, whichever comes first</FormLabel>
        <div className="mc-three">
          <WholeField
            control={control}
            name="everyDays"
            label="Days"
            max={3650}
            validate={(_, values) =>
              Boolean(values.everyDays.trim() || values.everyRunHours.trim() || values.everyRuns.trim()) ||
              'Enter at least one of the three.'
            }
          />
          <WholeField control={control} name="everyRunHours" label="Operating hours" max={100_000} />
          <WholeField control={control} name="everyRuns" label="Runs" max={100_000} />
        </div>
      </fieldset>
      <Controller
        control={control}
        name="steps"
        rules={{
          validate: (value) => {
            const steps = stepsOf(value);
            if (steps.length > 50) return 'Enter up to 50 steps.';
            return steps.every((step) => step.length <= 300) || 'A step has up to 300 characters.';
          },
        }}
        render={({ field, fieldState }) => (
          <TextArea
            id="mc-plan-steps"
            labelText="Steps, one per line (optional)"
            rows={4}
            invalid={Boolean(fieldState.error)}
            invalidText={fieldState.error?.message}
            {...field}
          />
        )}
      />
      <div className="mc-two">
        <Select id="mc-plan-who" labelText="Who does it?" {...register('assigneePersonId')}>
          <SelectItem value="" text="Whoever has time" />
          {[...people].map(([id, name]) => (
            <SelectItem key={id} value={id} text={name} />
          ))}
        </Select>
        <TextInput id="mc-plan-part" labelText="What is needed (optional)" maxLength={160} {...register('part')} />
        <WholeField control={control} name="minutes" label="Takes about (min)" max={10_000} />
        <WholeField control={control} name="aheadDays" label="In the to-dos from (days before)" min={0} max={365} />
      </div>
      <Controller
        control={control}
        name="blocksUse"
        render={({ field }) => (
          <Toggle
            id="mc-plan-blocks"
            size="sm"
            labelText="The machine cannot be used meanwhile"
            labelA="No"
            labelB="Yes"
            toggled={field.value}
            onToggle={field.onChange}
          />
        )}
      />
      {plan && (
        <div>
          <Button kind="danger--ghost" size="md" renderIcon={TrashCan} onClick={() => setDeleting(true)}>
            Delete plan
          </Button>
        </div>
      )}
    </MachineDialog>
  );
}

const stepsOf = (text: string) =>
  text
    .split('\n')
    .map((step) => step.trim())
    .filter(Boolean);
