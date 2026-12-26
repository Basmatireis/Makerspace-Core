import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SetTrainingRecordRequest, TrainingRecord } from '../../api/generated/models';
import { setPersonTrainingRecord } from '../../api/generated/trainings/trainings';
import { ApiError } from '../../api/http-client';
import { trainingKeys } from './queries';

export function trainingSaveError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.data?.code === 'stale_write') return 'Someone else changed this status. Reload the page and try again.';
    if (error.data?.code === 'training_inactive')
      return 'This training is inactive: you can remove the status or correct its date and notes, but not change it.';
    if (error.data?.code === 'training_record_self')
      return 'Changing the own training status needs its own permission.';
    if (error.status === 422) return 'Check the date: it cannot lie in the future.';
  }
  return 'Check your connection and try again.';
}

type Values = Pick<SetTrainingRecordRequest, 'status' | 'completedOn' | 'notes'>;

/** Sets a person's status for a training, guarded by the version of the record it was read with. */
export function useSaveTrainingRecord(personId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ record, values }: { record: TrainingRecord; values: Values }) =>
      setPersonTrainingRecord(personId, record.trainingId, { ...values, expectedVersion: record.version ?? null }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: trainingKeys.records(personId) }),
        client.invalidateQueries({ queryKey: trainingKeys.catalogue() }),
        // Open days derive their planned competencies from these records.
        client.invalidateQueries({ queryKey: ['open-days'] }),
        client.invalidateQueries({ queryKey: ['dashboard'] }),
      ]),
  });
}
