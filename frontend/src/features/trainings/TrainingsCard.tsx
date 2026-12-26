import { useRef, useState } from 'react';
import {
  Button,
  ComboBox,
  InlineNotification,
  OverflowMenu,
  OverflowMenuItem,
  Search,
  Select,
  SelectItem,
} from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import type { Person, TrainingRecord, TrainingStatus } from '../../api/generated/models';
import { ActionRow, ActionRows } from '../../app/components/ActionRows';
import { StackCard } from '../../app/components/CardList';
import { dateInAppTimeZone, formatDate } from '../../app/dateTime';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { InlineLoadingState } from '../../app/PageState';
import { useNotify } from '../../app/toasts';
import { useCurrentUser } from '../auth/auth';
import { canSetTrainingRecords, trainingRecordsOptions, trainingStatusLabels } from './queries';
import { TrainingRecordModal } from './TrainingRecordModal';
import { trainingSaveError, useSaveTrainingRecord } from './useSaveTrainingRecord';

const SHORT_LIST = 5;
const statuses: TrainingStatus[] = ['trained', 'trainer', 'not_trained'];

/**
 * What a person is trained on. The other trainings only appear when a new one is recorded. Readers see the status;
 * people with `training_records.update` change it for others, with `training_records.update.self` for themselves.
 * Self readers get no internal notes from the API.
 */
export function TrainingsCard({ person, own }: { person: Person; own: boolean }) {
  const canEdit = canSetTrainingRecords(useCurrentUser(), person.id);
  const notify = useNotify();
  const records = useQuery(trainingRecordsOptions(person.id));
  const save = useSaveTrainingRecord(person.id);
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<TrainingRecord | null>(null);
  const [removing, setRemoving] = useState<TrainingRecord | null>(null);
  const launcher = useRef<HTMLElement | null>(null);

  const items = records.data?.items ?? [];
  const recorded = items.filter((record) => record.status !== 'not_trained');
  const open = items.filter((record) => record.status === 'not_trained' && record.trainingActive);
  const many = recorded.length > SHORT_LIST;
  const words = query.trim().toLowerCase();
  const shown = all
    ? recorded.filter((record) => record.trainingName.toLowerCase().includes(words))
    : recorded.slice(0, SHORT_LIST);

  const setStatus = (record: TrainingRecord, status: TrainingStatus, done: string) =>
    save.mutate(
      {
        record,
        values:
          status === 'not_trained'
            ? { status }
            : {
                status,
                completedOn:
                  record.status === 'not_trained' ? dateInAppTimeZone(new Date()) : (record.completedOn ?? null),
                notes: record.notes ?? null,
              },
      },
      {
        onSuccess: () => {
          setAdding(false);
          setRemoving(null);
          notify({ kind: 'success', title: done });
        },
        onError: (error) =>
          status !== 'not_trained' &&
          notify({ kind: 'error', title: 'Training not saved', subtitle: trainingSaveError(error) }),
      },
    );

  return (
    <StackCard
      title={own ? 'Your trainings' : 'Trainings'}
      count={records.data ? recorded.length : undefined}
      action={
        canEdit &&
        open.length > 0 && (
          <Button kind="ghost" size="md" onClick={() => setAdding(!adding)}>
            {adding ? 'Cancel' : 'Record training'}
          </Button>
        )
      }
    >
      {records.isPending && <InlineLoadingState label="Loading trainings" />}
      {records.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Trainings unavailable"
          subtitle="Reload the page to try again."
        />
      )}
      {adding && (
        <ComboBox<TrainingRecord>
          id="record-training"
          size="md"
          autoAlign
          titleText="Training"
          placeholder="Search"
          items={open}
          itemToString={(record) => record?.trainingName ?? ''}
          shouldFilterItem={({ item, inputValue }) =>
            item.trainingName.toLowerCase().includes((inputValue ?? '').trim().toLowerCase())
          }
          disabled={save.isPending}
          onChange={({ selectedItem }) => {
            if (selectedItem)
              setStatus(
                selectedItem,
                'trained',
                own
                  ? `You are trained on ${selectedItem.trainingName}`
                  : `${person.firstName} is trained on ${selectedItem.trainingName}`,
              );
          }}
        />
      )}
      {all && many && (
        <Search
          size="md"
          labelText="Search trainings"
          placeholder="Search trainings"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      {records.data && recorded.length === 0 && !adding && <p className="person-quiet">Nothing yet.</p>}
      {all && recorded.length > 0 && shown.length === 0 && <p className="person-quiet">No training matches.</p>}
      {shown.length > 0 && (
        <ActionRows label="Trainings">
          {shown.map((record) => (
            <ActionRow key={record.trainingId} title={record.trainingName} text={recordText(record)}>
              {canEdit ? (
                <>
                  <Select
                    id={`training-${record.trainingId}`}
                    className="training-status"
                    size="sm"
                    inline
                    noLabel
                    labelText={`Status for ${record.trainingName}`}
                    aria-label={`Status for ${record.trainingName}`}
                    value={record.status}
                    disabled={save.isPending}
                    onChange={(event) => {
                      const status = event.target.value as TrainingStatus;
                      if (status === 'not_trained') {
                        save.reset();
                        setRemoving(record);
                      } else setStatus(record, status, `${record.trainingName}: ${trainingStatusLabels[status]}`);
                    }}
                  >
                    {statuses.map((status) => (
                      <SelectItem
                        key={status}
                        value={status}
                        text={trainingStatusLabels[status]}
                        // An inactive training can only be removed.
                        disabled={!record.trainingActive && status !== 'not_trained' && status !== record.status}
                      />
                    ))}
                  </Select>
                  <OverflowMenu
                    size="sm"
                    flipped
                    iconDescription={`More for ${record.trainingName}`}
                    ref={(node) => {
                      if (node && editing?.trainingId === record.trainingId) launcher.current = node;
                    }}
                  >
                    <OverflowMenuItem itemText="Date and notes" onClick={() => setEditing(record)} />
                  </OverflowMenu>
                </>
              ) : (
                trainingStatusLabels[record.status]
              )}
            </ActionRow>
          ))}
        </ActionRows>
      )}
      {many && (
        <Button
          kind="ghost"
          size="md"
          className="person-page__more"
          onClick={() => {
            setAll(!all);
            setQuery('');
          }}
        >
          {all ? 'Show fewer' : `Show all ${recorded.length}`}
        </Button>
      )}
      {editing && (
        <TrainingRecordModal
          personId={person.id}
          record={editing}
          launcher={launcher}
          onClose={() => setEditing(null)}
        />
      )}
      <DestructiveActionDialog
        open={removing !== null}
        title={`Remove ${removing?.trainingName ?? ''}?`}
        fate="permanent"
        confirmLabel="Remove training"
        pending={save.isPending}
        error={save.isError ? trainingSaveError(save.error) : undefined}
        onClose={() => {
          setRemoving(null);
          save.reset();
        }}
        onConfirm={() => removing && setStatus(removing, 'not_trained', `${removing.trainingName} removed`)}
      >
        <p>The status, its date and its notes are deleted. The training can be recorded again at any time.</p>
      </DestructiveActionDialog>
    </StackCard>
  );
}

function recordText(record: TrainingRecord): string | undefined {
  return (
    [
      record.completedOn ? `Since ${formatDate(record.completedOn)}` : '',
      record.trainingActive ? '' : 'Inactive training',
      record.notes ?? '',
    ]
      .filter(Boolean)
      .join(' · ') || undefined
  );
}
