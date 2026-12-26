import { type RefObject, useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { InlineNotification, Modal, RadioButton, RadioButtonGroup, Stack, TextArea } from '@carbon/react';
import type { TrainingRecord, TrainingStatus } from '../../api/generated/models';
import { DateInput } from '../../app/DateInput';
import { trainingStatusLabels } from './queries';
import { trainingSaveError, useSaveTrainingRecord } from './useSaveTrainingRecord';

type Values = { status: TrainingStatus; completedOn: string; notes: string };

const statuses: TrainingStatus[] = ['not_trained', 'trained', 'trainer'];

/** Sets one person's status for one training: a single three-state choice, plus date and internal notes. */
export function TrainingRecordModal({
  personId,
  record,
  launcher,
  onClose,
}: {
  personId: string;
  record: TrainingRecord;
  /** The button that opened the dialog; it gets the focus back. */
  launcher: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const { control, handleSubmit, watch } = useForm<Values>({
    defaultValues: { status: record.status, completedOn: record.completedOn ?? '', notes: record.notes ?? '' },
  });
  const status = watch('status');
  useEffect(() => {
    const button = launcher.current;
    return () => button?.focus();
  }, [launcher]);
  const save = useSaveTrainingRecord(personId);
  const submit = handleSubmit((values) =>
    save.mutate(
      {
        record,
        values:
          values.status === 'not_trained'
            ? { status: values.status }
            : { status: values.status, completedOn: values.completedOn || null, notes: values.notes.trim() || null },
      },
      { onSuccess: onClose },
    ),
  );

  return (
    <Modal
      open
      size="sm"
      modalHeading={record.trainingName}
      modalLabel="Training status"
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
              title="Status not saved"
              subtitle={trainingSaveError(save.error)}
            />
          )}
          <Controller
            control={control}
            name="status"
            render={({ field }) => (
              <RadioButtonGroup
                legendText="Status"
                name="training-status"
                orientation="vertical"
                valueSelected={field.value}
                onChange={(value) => field.onChange(value as TrainingStatus)}
                helperText="Can train others includes being trained. Open days show only the competency, never who trains."
              >
                {statuses.map((value) => (
                  <RadioButton
                    key={value}
                    id={`training-status-${value}`}
                    labelText={trainingStatusLabels[value]}
                    value={value}
                    disabled={!record.trainingActive && value !== 'not_trained' && value !== record.status}
                  />
                ))}
              </RadioButtonGroup>
            )}
          />
          {status !== 'not_trained' && (
            <>
              <Controller
                control={control}
                name="completedOn"
                render={({ field }) => (
                  <DateInput
                    id="training-completed-on"
                    labelText="Completed on (optional)"
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
              <Controller
                control={control}
                name="notes"
                rules={{ maxLength: { value: 2000, message: 'Notes are limited to 2000 characters.' } }}
                render={({ field, fieldState }) => (
                  <TextArea
                    id="training-notes"
                    labelText="Internal notes (optional)"
                    helperText="Visible to people who manage training records, not to the person. Do not enter health or medical details."
                    rows={3}
                    maxCount={2000}
                    enableCounter
                    invalid={Boolean(fieldState.error)}
                    invalidText={fieldState.error?.message}
                    {...field}
                  />
                )}
              />
            </>
          )}
        </Stack>
      </form>
    </Modal>
  );
}
