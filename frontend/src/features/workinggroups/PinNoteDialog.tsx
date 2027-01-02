import type { ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { InlineNotification, Modal, RadioButton, RadioButtonGroup, Stack, TextArea } from '@carbon/react';
import { createWorkingGroupNote } from '../../api/generated/working-groups/working-groups';
import { useNotify } from '../../app/toasts';
import { saveErrorText, useWgMutation } from './useWgMutation';

function FormModal({
  heading,
  primary,
  pending,
  error,
  onClose,
  onSubmit,
  children,
}: {
  heading: string;
  primary: string;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      open
      size="sm"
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
          {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={error} />}
          {children}
        </Stack>
      </form>
    </Modal>
  );
}

interface NoteValues {
  text: string;
  audience: 'group' | 'public';
}

/** Pins a note to a group's board (for the group or for everyone); without a group it is a makerspace note for everyone. */
export function PinNoteDialog({ groupId, onClose }: { groupId?: string; onClose: () => void }) {
  const notify = useNotify();
  const { control, handleSubmit } = useForm<NoteValues>({ defaultValues: { text: '', audience: 'group' } });
  const create = useWgMutation((values: NoteValues) =>
    createWorkingGroupNote({
      groupId,
      public: !groupId || values.audience === 'public',
      text: values.text.trim(),
    }),
  );
  const submit = handleSubmit((values) =>
    create.mutate(values, {
      onSuccess: () => {
        notify({ kind: 'success', title: 'Note pinned' });
        onClose();
      },
    }),
  );
  return (
    <FormModal
      heading="Pin a note"
      primary="Pin"
      pending={create.isPending}
      error={saveErrorText(create.error)}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Controller
        control={control}
        name="text"
        rules={{
          validate: (value) => (value.trim() !== '' && value.trim().length <= 500) || 'Enter up to 500 characters.',
        }}
        render={({ field, fieldState }) => (
          <TextArea
            id="wg-note-text"
            labelText="Note"
            rows={4}
            enableCounter
            maxCount={500}
            invalid={Boolean(fieldState.error)}
            invalidText={fieldState.error?.message}
            {...field}
          />
        )}
      />
      {groupId && (
        <Controller
          control={control}
          name="audience"
          render={({ field }) => (
            <RadioButtonGroup
              legendText="Who sees it"
              name="wg-note-audience"
              orientation="vertical"
              valueSelected={field.value}
              onChange={(value) => field.onChange(value)}
            >
              <RadioButton id="wg-note-group" labelText="The group" value="group" />
              <RadioButton id="wg-note-public" labelText="Everyone" value="public" />
            </RadioButtonGroup>
          )}
        />
      )}
    </FormModal>
  );
}
