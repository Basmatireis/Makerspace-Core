import {
  Button,
  ComposedModal,
  InlineNotification,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Select,
  SelectItem,
  Stack,
  TextArea,
  TextInput,
} from '@carbon/react';
import { useMutation } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { updateEventFile } from '../../api/generated/events/events';
import type { EventFile, UpdateEventFileRequest } from '../../api/generated/models';
import { useLatestCallback } from '../../app/useLatestCallback';
import { eventMutationMessage } from './errors';
import { DialogProps } from './eventDialogProps';

type FileValues = { description: string; visibility: EventFile['visibility'] };

export function FileEditDialog({
  eventId,
  file,
  open = true,
  onClose,
  onSaved,
  onDirtyChange,
}: DialogProps & { file: EventFile }) {
  const formId = `edit-event-file-${file.id}`;
  const form = useForm<FileValues>({
    defaultValues: { description: file.description ?? '', visibility: file.visibility },
  });
  const isBanner = file.isBanner || file.isOverviewBanner;
  const mutation = useMutation({
    mutationFn: (value: FileValues) =>
      updateEventFile(eventId, file.id, {
        description: value.description || null,
        visibility: value.visibility,
        expectedVersion: file.version,
      } satisfies UpdateEventFileRequest),
    onSuccess: onSaved,
  });
  useEffect(() => {
    onDirtyChange?.(form.formState.isDirty);
  }, [form.formState.isDirty, onDirtyChange]);
  const close = useLatestCallback(() => {
    if (!mutation.isPending) onClose();
    return false;
  });
  const submit = form.handleSubmit((value) => {
    if (!mutation.isPending) mutation.mutate(value);
  });
  return (
    <ComposedModal open={open} onClose={close} size="sm" preventCloseOnClickOutside>
      <ModalHeader title="Edit file details" />
      <ModalBody>
        <form id={formId} onSubmit={(event) => void submit(event)}>
          <Stack gap={5}>
            {mutation.error && (
              <InlineNotification
                kind="error"
                lowContrast
                hideCloseButton
                title="File not saved"
                subtitle={eventMutationMessage(mutation.error)}
              />
            )}
            <TextInput id={`${formId}-name`} labelText="File" value={file.originalFilename} readOnly />
            <Controller
              name="description"
              control={form.control}
              render={({ field }) => (
                <TextArea {...field} id={`${formId}-description`} labelText="Description (optional)" />
              )}
            />
            <Controller
              name="visibility"
              control={form.control}
              render={({ field }) => (
                <Select {...field} id={`${formId}-visibility`} labelText="Visibility" disabled={isBanner}>
                  <SelectItem value="internal" text="Internal" />
                  <SelectItem value="public" text="Public" />
                </Select>
              )}
            />
            {isBanner && (
              <p className="section-description">
                Public because the website shows this image as a banner. Choose another one under “Banners on the
                website” first.
              </p>
            )}
          </Stack>
        </form>
      </ModalBody>
      <ModalFooter>
        <Button kind="secondary" disabled={mutation.isPending} onClick={close}>
          Cancel
        </Button>
        <Button type="submit" form={formId} disabled={mutation.isPending}>
          Save changes
        </Button>
      </ModalFooter>
    </ComposedModal>
  );
}
