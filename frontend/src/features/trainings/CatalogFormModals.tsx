import { Controller, useForm, useWatch } from 'react-hook-form';
import { InlineNotification, Modal, MultiSelect, NumberInput, Stack, TextArea, TextInput, Toggle } from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CompetencyCategory, CompetencyIcon, EventDrawing, Process, Training } from '../../api/generated/models';
import {
  createCompetencyCategory,
  createTraining,
  updateCompetencyCategory,
  updateTraining,
} from '../../api/generated/trainings/trainings';
import { ApiError } from '../../api/http-client';
import { refusedFieldOf } from '../../api/refusedField';
import { CompetencyLookFields } from './CompetencyLookFields';
import { trainingKeys } from './queries';

function saveError(error: unknown, exists: string): string {
  if (error instanceof ApiError) {
    if (error.data?.code === 'stale_write') return 'Someone else changed this entry. Close the dialog and try again.';
    if (error.data?.code?.endsWith('_exists')) return exists;
    if (error.status === 422 || error.status === 400)
      return refusedFieldOf(error.data) ? error.message : 'Check the fields and try again.';
  }
  return 'Check your connection and try again.';
}

type CategoryValues = {
  name: string;
  description: string;
  active: boolean;
  showOnWebsite: boolean;
  websiteIcon: CompetencyIcon | null;
  websiteDrawing: EventDrawing | null;
  sortOrder: number;
};

/** Creates or edits a competency category: the label open days show publicly. */
export function CategoryFormModal({ category, onClose }: { category?: CompetencyCategory; onClose: () => void }) {
  const client = useQueryClient();
  const { control, handleSubmit, setValue } = useForm<CategoryValues>({
    defaultValues: {
      name: category?.name ?? '',
      description: category?.description ?? '',
      active: category?.active ?? true,
      showOnWebsite: category?.showOnWebsite ?? true,
      websiteIcon: category?.websiteIcon ?? null,
      websiteDrawing: category?.websiteDrawing ?? null,
      sortOrder: category?.sortOrder ?? 0,
    },
  });
  const save = useMutation({
    mutationFn: (values: CategoryValues) => {
      const body = {
        name: values.name.trim(),
        description: values.description.trim() || null,
        active: values.active,
        showOnWebsite: values.showOnWebsite,
        websiteIcon: values.websiteIcon,
        websiteDrawing: values.websiteDrawing,
        sortOrder: Number(values.sortOrder),
      };
      return category
        ? updateCompetencyCategory(category.id, { ...body, expectedVersion: category.version })
        : createCompetencyCategory(body);
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: trainingKeys.all }),
        client.invalidateQueries({ queryKey: ['open-days'] }),
        client.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
      onClose();
    },
  });
  const submit = handleSubmit((values) => save.mutate(values));
  const [name, showOnWebsite, websiteIcon, websiteDrawing] = useWatch({
    control,
    name: ['name', 'showOnWebsite', 'websiteIcon', 'websiteDrawing'],
  });
  return (
    <Modal
      open
      size="md"
      modalHeading={category ? 'Edit competency' : 'Add competency'}
      primaryButtonText={save.isPending ? 'Saving…' : 'Save'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={save.isPending}
      preventCloseOnClickOutside
      shouldSubmitOnEnter={false}
      onRequestClose={() => {
        if (!save.isPending) onClose();
      }}
      onRequestSubmit={() => void submit()}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Stack gap={6}>
          {save.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Competency not saved"
              subtitle={saveError(save.error, 'A competency with this name already exists.')}
            />
          )}
          <Controller
            control={control}
            name="name"
            rules={{
              validate: (value) => (value.trim() !== '' && value.trim().length <= 120) || 'Enter up to 120 characters.',
            }}
            render={({ field, fieldState }) => (
              <TextInput
                id="competency-name"
                labelText="Public label"
                helperText="Shown for open days, for example “3D printing”."
                invalid={Boolean(fieldState.error)}
                invalidText={fieldState.error?.message}
                {...field}
              />
            )}
          />
          <Controller
            control={control}
            name="description"
            render={({ field }) => (
              <TextArea id="competency-description" labelText="Internal description (optional)" rows={2} {...field} />
            )}
          />
          <Controller
            control={control}
            name="sortOrder"
            render={({ field }) => (
              <NumberInput
                id="competency-sort-order"
                label="Sort order"
                helperText="Lower numbers come first; equal numbers sort by label."
                min={-10000}
                max={10000}
                step={10}
                value={field.value}
                onChange={(_, { value }) => field.onChange(Number(value))}
              />
            )}
          />
          <Controller
            control={control}
            name="active"
            render={({ field }) => (
              <Toggle
                id="competency-active"
                labelText="Active"
                labelA="Inactive: open days no longer show it"
                labelB="Active"
                toggled={field.value}
                onToggle={field.onChange}
              />
            )}
          />
          <Controller
            control={control}
            name="showOnWebsite"
            render={({ field }) => (
              <Toggle
                id="competency-website"
                labelText="Show on website"
                labelA="Hidden on the website and in the public calendar"
                labelB="Shown"
                toggled={field.value}
                onToggle={field.onChange}
              />
            )}
          />
          {showOnWebsite && (
            <CompetencyLookFields
              name={name}
              icon={websiteIcon}
              drawing={websiteDrawing}
              onIcon={(value) => setValue('websiteIcon', value)}
              onDrawing={(value) => setValue('websiteDrawing', value)}
            />
          )}
        </Stack>
      </form>
    </Modal>
  );
}

type TrainingValues = {
  name: string;
  description: string;
  active: boolean;
  sortOrder: number;
  competencyIds: string[];
  processIds: string[];
};

/** Creates or edits a training, the competencies it feeds and the processes it covers. */
export function TrainingFormModal({
  training,
  categories,
  processes,
  onClose,
}: {
  training?: Training;
  categories: readonly CompetencyCategory[];
  /** Undefined when the person may not read processes; the links are then kept as they are. */
  processes: readonly Process[] | undefined;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const { control, handleSubmit } = useForm<TrainingValues>({
    defaultValues: {
      name: training?.name ?? '',
      description: training?.description ?? '',
      active: training?.active ?? true,
      sortOrder: training?.sortOrder ?? 0,
      competencyIds: training?.competencyIds ?? [],
      processIds: training?.processIds ?? [],
    },
  });
  const save = useMutation({
    mutationFn: (values: TrainingValues) => {
      const body = {
        name: values.name.trim(),
        description: values.description.trim() || null,
        active: values.active,
        sortOrder: Number(values.sortOrder),
        competencyIds: values.competencyIds,
        processIds: values.processIds,
      };
      return training
        ? updateTraining(training.id, { ...body, expectedVersion: training.version })
        : createTraining(body);
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: trainingKeys.all }),
        client.invalidateQueries({ queryKey: ['open-days'] }),
        client.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
      onClose();
    },
  });
  const submit = handleSubmit((values) => save.mutate(values));
  const categoryItems = categories.filter(
    (category) => category.active || training?.competencyIds.includes(category.id),
  );
  const processItems = (processes ?? []).filter((item) => item.active || training?.processIds.includes(item.id));
  return (
    <Modal
      open
      size="md"
      modalHeading={training ? 'Edit training' : 'Add training'}
      primaryButtonText={save.isPending ? 'Saving…' : 'Save'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={save.isPending}
      preventCloseOnClickOutside
      shouldSubmitOnEnter={false}
      onRequestClose={() => {
        if (!save.isPending) onClose();
      }}
      onRequestSubmit={() => void submit()}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Stack gap={6}>
          {save.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Training not saved"
              subtitle={saveError(save.error, 'A training with this name already exists.')}
            />
          )}
          <Controller
            control={control}
            name="name"
            rules={{
              validate: (value) => (value.trim() !== '' && value.trim().length <= 150) || 'Enter up to 150 characters.',
            }}
            render={({ field, fieldState }) => (
              <TextInput
                id="training-name"
                labelText="Name"
                helperText="Internal, for example “Bambu Lab H2D – operation”."
                invalid={Boolean(fieldState.error)}
                invalidText={fieldState.error?.message}
                {...field}
              />
            )}
          />
          <Controller
            control={control}
            name="description"
            render={({ field }) => (
              <TextArea id="training-description" labelText="Description (optional)" rows={2} {...field} />
            )}
          />
          <Controller
            control={control}
            name="competencyIds"
            render={({ field }) => (
              <MultiSelect<CompetencyCategory>
                autoAlign
                id="training-competencies"
                titleText="Competencies"
                helperText="Open days show these when a supervisor with this training is assigned."
                label="Choose competencies"
                items={categoryItems}
                itemToString={(item) => item?.name ?? ''}
                selectedItems={categoryItems.filter((item) => field.value.includes(item.id))}
                onChange={({ selectedItems }) => field.onChange((selectedItems ?? []).map((item) => item.id))}
              />
            )}
          />
          {processes && (
            <Controller
              control={control}
              name="processIds"
              render={({ field }) => (
                <MultiSelect<Process>
                  autoAlign
                  id="training-processes"
                  titleText="Processes (optional)"
                  label="Choose processes"
                  items={processItems}
                  itemToString={(item) => item?.name ?? ''}
                  selectedItems={processItems.filter((item) => field.value.includes(item.id))}
                  onChange={({ selectedItems }) => field.onChange((selectedItems ?? []).map((item) => item.id))}
                />
              )}
            />
          )}
          <Controller
            control={control}
            name="sortOrder"
            render={({ field }) => (
              <NumberInput
                id="training-sort-order"
                label="Sort order"
                min={-10000}
                max={10000}
                step={10}
                value={field.value}
                onChange={(_, { value }) => field.onChange(Number(value))}
              />
            )}
          />
          <Controller
            control={control}
            name="active"
            render={({ field }) => (
              <Toggle
                id="training-active"
                labelText="Active"
                labelA="Inactive: records stay but no longer count for open days"
                labelB="Active"
                toggled={field.value}
                onToggle={field.onChange}
              />
            )}
          />
        </Stack>
      </form>
    </Modal>
  );
}
