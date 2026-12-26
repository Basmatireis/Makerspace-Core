import { Button, Checkbox, InlineNotification, Select, SelectItem, Stack, TextInput } from '@carbon/react';
import { Controller, useForm } from 'react-hook-form';
import type { WorkingGroupFinanceRules, WorkingGroupProjectUnitKind } from '../../api/generated/models';
import { setWorkingGroupFinanceRules } from '../../api/generated/working-groups/working-groups';
import { useNotify } from '../../app/toasts';
import { taskErrorText, useWgMutation } from './useWgMutation';
import { WorkingGroupPersonCombo, type PersonChoice } from './WorkingGroupPersonCombo';

interface Values {
  unitKind: WorkingGroupProjectUnitKind;
  unitName: string;
  addGroupName: boolean;
  responsible: PersonChoice | null;
  place: string;
  awarenessEmail: string;
}

const UNITS: Record<WorkingGroupProjectUnitKind, string> = {
  stv: 'Studienvertretung',
  uv: 'Universitätsvertretung',
  referat: 'Referat',
};

/** What the app writes on every form for HTU, and who else gets the awareness concepts. */
export function RequestDefaults({ rules }: { rules: WorkingGroupFinanceRules }) {
  const notify = useNotify();
  const { request } = rules;
  const person = request?.responsiblePerson;
  const { control, register, handleSubmit, formState } = useForm<Values>({
    defaultValues: {
      unitKind: request?.unitKind ?? 'referat',
      unitName: request?.unitName ?? '',
      addGroupName: request?.addGroupName ?? false,
      responsible: person ? { id: person.personId, label: person.displayName } : null,
      place: request?.place ?? '',
      awarenessEmail: request?.awarenessEmail ?? '',
    },
  });
  const save = useWgMutation((values: Values) =>
    setWorkingGroupFinanceRules({
      expectedVersion: rules.version,
      projectThreshold: rules.projectThreshold,
      offersThreshold: rules.offersThreshold,
      request: {
        unitKind: values.unitKind,
        unitName: values.unitName.trim(),
        addGroupName: values.addGroupName,
        responsiblePersonId: values.responsible?.id ?? null,
        place: values.place.trim(),
        awarenessEmail: values.awarenessEmail.trim(),
      },
    }),
  );
  const submit = handleSubmit((values) =>
    save.mutate(values, { onSuccess: () => notify({ kind: 'success', title: 'Saved' }) }),
  );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Stack gap={5}>
        <div className="wg-grid2">
          <Select id="wg-req-unit" labelText="Part of HTU" {...register('unitKind')}>
            {Object.entries(UNITS).map(([id, label]) => (
              <SelectItem key={id} value={id} text={label} />
            ))}
          </Select>
          <TextInput id="wg-req-name" labelText="Name on the form" maxLength={120} {...register('unitName')} />
        </div>
        <Controller
          control={control}
          name="addGroupName"
          render={({ field }) => (
            <Checkbox
              id="wg-req-group"
              labelText="Add the working group to the name"
              checked={field.value}
              onChange={(_, { checked }) => field.onChange(checked)}
            />
          )}
        />
        <Controller
          control={control}
          name="responsible"
          render={({ field }) => (
            <WorkingGroupPersonCombo
              id="wg-req-person"
              titleText="Cost centre manager"
              helperText="Stands on the forms. Has to be somebody who manages the finances."
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <TextInput id="wg-req-place" labelText="Place next to the date" maxLength={80} {...register('place')} />
        <TextInput
          id="wg-req-awareness"
          labelText="E-mail address for awareness concepts"
          helperText="HTU: awareness@htugraz.at. Empty: they only go to the finance address."
          type="email"
          maxLength={200}
          invalid={Boolean(formState.errors.awarenessEmail)}
          invalidText={formState.errors.awarenessEmail?.message}
          {...register('awarenessEmail', {
            validate: (value) =>
              value.trim() === '' || /^\S+@\S+\.\S+$/.test(value.trim()) || 'Enter an e-mail address.',
          })}
        />
        {save.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Not saved"
            subtitle={taskErrorText(save.error, 'Reload and try again.')}
          />
        )}
        <div>
          <Button type="submit" size="md" disabled={save.isPending}>
            Save
          </Button>
        </div>
      </Stack>
    </form>
  );
}
