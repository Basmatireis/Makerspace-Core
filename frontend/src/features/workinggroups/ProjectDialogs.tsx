import { useState } from 'react';
import { Checkbox, Select, SelectItem, TextArea, TextInput } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import type { WorkingGroupBudgetChoice, WorkingGroupProject, WorkingGroupSummary } from '../../api/generated/models';
import {
  completeWorkingGroupProject,
  createWorkingGroupProject,
  setWorkingGroupProjectBudget,
  updateWorkingGroupProject,
  uploadWorkingGroupProjectAwarenessConcept,
} from '../../api/generated/working-groups/working-groups';
import { ApiError } from '../../api/http-client';
import { refusedFieldOf } from '../../api/refusedField';
import { DateInput } from '../../app/DateInput';
import { useNotify } from '../../app/toasts';
import { fromCents, moneyInputText, parseMoneyInput, toCents } from '../orders/money';
import { BudgetSelect } from './BudgetSelect';
import { budgetChoice, budgetValue } from './budgetModel';
import { FilePick, Shell } from './DialogShell';
import { fileHeaders, fileProblem } from './financeModel';
import { conceptDue, conceptHint } from './formModel';
import { orderGroups, workingGroupsOptions } from './queries';
import { formatDateOnly } from './taskModel';
import { createErrorText, fieldErrorText, taskErrorText, useWgMutation } from './useWgMutation';

const MARKED_FIELDS = ['title', 'endsOn', 'people', 'plannedIncome'] as const;

const pdfProblem = (file: File | null) => (file && file.type !== 'application/pdf' ? 'Only a PDF.' : fileProblem(file));

/** The event a new project is for: it brings its name, its days, its group and its budget. */
export interface ProjectEvent {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  groupId?: string | null;
  budget: WorkingGroupBudgetChoice;
}

interface ProjectValues {
  groupId: string;
  budget: string;
  title: string;
  goal: string;
  startsOn: string;
  endsOn: string;
  people: string;
  plannedIncome: string;
  alcohol: boolean;
  advanceRequested: boolean;
  concept: File | null;
}

function startValues(
  project: WorkingGroupProject | undefined,
  event: ProjectEvent | undefined,
  groupId: string,
): ProjectValues {
  return {
    groupId: project ? (project.groupId ?? '') : event ? (event.groupId ?? '') : groupId,
    budget: project
      ? budgetValue(project.budgetSource, project.budgetGroupId)
      : event
        ? budgetValue(event.budget.source, event.budget.groupId)
        : groupId || 'shared',
    title: project?.title ?? event?.name ?? '',
    goal: project?.goal ?? '',
    startsOn: project?.startsOn ?? event?.startsOn ?? '',
    endsOn: project?.endsOn ?? event?.endsOn ?? '',
    people: String(project?.people ?? (event ? '' : 0)),
    plannedIncome: moneyInputText(toCents(project?.plannedIncome ?? '0')),
    alcohol: project?.alcohol ?? false,
    advanceRequested: project?.advanceRequested ?? false,
    concept: null,
  };
}

/** "Start a project" and "Edit". The costs are planned on the project's own page. */
export function ProjectDialog({
  groups,
  initialGroupId,
  project,
  event,
  onClose,
  onSaved,
}: {
  /** The groups the viewer may start a project in. */
  groups: readonly Pick<WorkingGroupSummary, 'id' | 'name'>[];
  initialGroupId: string;
  project?: WorkingGroupProject;
  event?: ProjectEvent;
  onClose: () => void;
  onSaved?: (project: WorkingGroupProject) => void;
}) {
  const notify = useNotify();
  const allGroups = useQuery(workingGroupsOptions);
  const { control, register, handleSubmit, watch, formState, setError, getValues, setValue } = useForm<ProjectValues>({
    defaultValues: startValues(project, event, initialGroupId),
  });
  const people = Number(watch('people')) || 0;
  const startsOn = watch('startsOn');
  const concept = conceptHint(people, watch('alcohol'));
  const save = useWgMutation(async (values: ProjectValues) => {
    const budget = budgetChoice(values.budget);
    const count = Number(values.people);
    const body = {
      title: values.title.trim(),
      goal: values.goal.trim(),
      budgetSource: budget.source,
      budgetGroupId: budget.groupId ?? null,
      startsOn: values.startsOn || null,
      endsOn: values.endsOn || null,
      people: count,
      plannedIncome: fromCents(count > 0 ? (parseMoneyInput(values.plannedIncome) ?? 0) : 0),
      alcohol: count > 0 && values.alcohol,
      advanceRequested: values.advanceRequested,
    };
    const saved = project
      ? await updateWorkingGroupProject(project.id, { ...body, expectedVersion: project.version })
      : await createWorkingGroupProject({ ...body, groupId: values.groupId || null, eventId: event?.id ?? null });
    if (count > 0 && values.concept) {
      try {
        await uploadWorkingGroupProjectAwarenessConcept(saved.id, values.concept, {
          headers: fileHeaders(values.concept),
        });
      } catch {
        // The project itself is saved; the concept can be attached on its page.
        notify({ kind: 'warning', title: 'The awareness concept was not attached', subtitle: 'Try it again below.' });
      }
    }
    onSaved?.(saved);
  });
  // A field the server refused is marked at the field, too.
  const submit = handleSubmit((values) =>
    save.mutate(values, {
      onSuccess: onClose,
      onError: (error) => {
        const field = error instanceof ApiError ? refusedFieldOf(error.data) : undefined;
        const marked = MARKED_FIELDS.find((name) => name === field);
        const message = fieldErrorText(error);
        if (marked && message) setError(marked, { type: 'server', message });
      },
    }),
  );

  return (
    <Shell
      heading={project ? 'Edit project' : 'New project'}
      label={event?.name ?? project?.groupName}
      primary={project ? 'Save' : 'Start project'}
      size="md"
      pending={save.isPending}
      error={
        save.isError
          ? (project ? taskErrorText : createErrorText)(save.error, 'Check the fields and try again.')
          : undefined
      }
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <TextInput
        id="wg-pj-title"
        labelText="Title"
        invalid={Boolean(formState.errors.title)}
        invalidText={formState.errors.title?.message}
        {...register('title', { validate: (value) => value.trim() !== '' || 'Enter a title.' })}
      />
      <TextArea
        id="wg-pj-goal"
        labelText="What is it for?"
        helperText="Short. This text goes on the form for HTU."
        rows={3}
        {...register('goal')}
      />
      <div className="wg-grid2">
        {!project && (
          <Select
            id="wg-pj-group"
            labelText="Working group"
            {...register('groupId', {
              // The budget follows the group until somebody chooses another one.
              onChange: (change: { target: { value: string } }) => {
                if (!formState.dirtyFields.budget) {
                  setValue('budget', change.target.value || 'shared', { shouldDirty: false });
                }
              },
            })}
          >
            <SelectItem value="" text="No working group" />
            {groups.map((group) => (
              <SelectItem key={group.id} value={group.id} text={group.name} />
            ))}
          </Select>
        )}
        <Controller
          control={control}
          name="budget"
          rules={{ required: true }}
          render={({ field }) => (
            <BudgetSelect
              id="wg-pj-budget"
              groups={orderGroups(allGroups.data?.items ?? [])}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
      </div>
      {event && !project ? (
        <p className="wg-helper">
          Date from the event: {formatDateOnly(event.startsOn)}
          {event.endsOn !== event.startsOn && ` to ${formatDateOnly(event.endsOn)}`}
        </p>
      ) : (
        <div className="wg-grid2">
          <Controller
            control={control}
            name="startsOn"
            render={({ field }) => (
              <DateInput id="wg-pj-from" labelText="From" value={field.value} onChange={field.onChange} />
            )}
          />
          <Controller
            control={control}
            name="endsOn"
            rules={{
              validate: (value) =>
                !value || !getValues('startsOn') || value >= getValues('startsOn') || 'Until must not be before From.',
            }}
            render={({ field, fieldState }) => (
              <DateInput
                id="wg-pj-until"
                labelText="Until"
                value={field.value}
                onChange={field.onChange}
                invalid={Boolean(fieldState.error)}
                invalidText={fieldState.error?.message}
              />
            )}
          />
        </div>
      )}
      <div className="wg-grid2">
        <TextInput
          id="wg-pj-people"
          labelText="People taking part"
          helperText={event ? undefined : '0 if it is not an event'}
          inputMode="numeric"
          invalid={Boolean(formState.errors.people)}
          invalidText={formState.errors.people?.message}
          {...register('people', {
            validate: (value) =>
              (/^\d+$/.test(value.trim()) && (!event || Number(value) > 0)) ||
              (event ? 'Enter how many people you expect.' : 'Enter a whole number of 0 or more.'),
          })}
        />
        {people > 0 && (
          <TextInput
            id="wg-pj-income"
            labelText="Expected income"
            inputMode="decimal"
            invalid={Boolean(formState.errors.plannedIncome)}
            invalidText={formState.errors.plannedIncome?.message}
            {...register('plannedIncome', {
              validate: (value) => parseMoneyInput(value) !== null || 'Enter an amount.',
            })}
          />
        )}
      </div>
      {people > 0 && (
        <>
          <CheckField control={control} name="alcohol" id="wg-pj-alcohol" label="There is alcohol" />
          <Controller
            control={control}
            name="concept"
            rules={{ validate: (value) => pdfProblem(value) ?? true }}
            render={({ field, fieldState }) => (
              <FilePick
                label="Awareness concept (PDF)"
                accept="application/pdf"
                hint={
                  concept.advised && startsOn
                    ? `${concept.text} HTU wants it by ${formatDateOnly(conceptDue(startsOn))}.`
                    : concept.text
                }
                file={field.value}
                current={project?.hasAwarenessConcept ? 'Attached' : undefined}
                invalidText={fieldState.error?.message}
                onPick={field.onChange}
              />
            )}
          />
        </>
      )}
      <CheckField
        control={control}
        name="advanceRequested"
        id="wg-pj-advance"
        label="We need an advance"
        helperText="For all of the costs or a part. You fill in the Vorschussantrag with the plan, and HTU gets both together."
      />
    </Shell>
  );
}

function CheckField({
  control,
  name,
  id,
  label,
  helperText,
}: {
  control: ReturnType<typeof useForm<ProjectValues>>['control'];
  name: 'alcohol' | 'advanceRequested';
  id: string;
  label: string;
  helperText?: string;
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Checkbox
          id={id}
          labelText={label}
          helperText={helperText}
          checked={field.value}
          onChange={(_, { checked }) => field.onChange(checked)}
        />
      )}
    />
  );
}

/** Closing a project, with a few words on how it went. */
export function CloseProjectDialog({ project, onClose }: { project: WorkingGroupProject; onClose: () => void }) {
  const [report, setReport] = useState(project.completionReport ?? '');
  const save = useWgMutation(() =>
    completeWorkingGroupProject(project.id, { expectedVersion: project.version, report: report.trim() || undefined }),
  );
  return (
    <Shell
      heading="Close the project"
      label={project.title}
      primary="Close project"
      pending={save.isPending}
      error={save.isError ? taskErrorText(save.error, 'It could not be closed.') : undefined}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined, { onSuccess: onClose })}
    >
      {!project.settled && <p>Not everything is paid yet. Nothing more can be bought once the project is closed.</p>}
      <TextArea
        id="wg-pj-report"
        labelText="How did it go? (optional)"
        rows={4}
        maxCount={2000}
        enableCounter={false}
        value={report}
        onChange={(event) => setReport(event.target.value)}
      />
    </Shell>
  );
}

/** Management may let another budget pay, at any time. */
export function ProjectBudgetDialog({ project, onClose }: { project: WorkingGroupProject; onClose: () => void }) {
  const groups = useQuery(workingGroupsOptions);
  const [value, setValue] = useState(budgetValue(project.budgetSource, project.budgetGroupId));
  const [reason, setReason] = useState('');
  const save = useWgMutation(() =>
    setWorkingGroupProjectBudget(project.id, {
      expectedVersion: project.version,
      budget: budgetChoice(value),
      reason: reason.trim() || undefined,
    }),
  );
  return (
    <Shell
      heading="Change the budget"
      label={project.title}
      primary="Save"
      pending={save.isPending}
      error={save.isError ? taskErrorText(save.error, 'It could not be saved.') : undefined}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined, { onSuccess: onClose })}
    >
      <BudgetSelect
        id="wg-pj-other-budget"
        groups={orderGroups(groups.data?.items ?? [])}
        value={value}
        onChange={setValue}
      />
      <TextInput
        id="wg-pj-budget-why"
        labelText="Reason (optional)"
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </Shell>
  );
}
