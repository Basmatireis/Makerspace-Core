import {
  Button,
  ComposedModal,
  FileUploaderButton,
  InlineNotification,
  ModalBody,
  ModalFooter,
  ModalHeader,
  RadioTile,
  Stack,
  TileGroup,
} from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getUploadEventFileUrl, setEventBanner } from '../../../api/generated/events/events';
import type { Event, EventBannerPlace, EventDrawing, EventFile } from '../../../api/generated/models';
import { apiFetch } from '../../../api/http-client';
import { useLatestCallback } from '../../../app/useLatestCallback';
import { DRAWING_LABELS, DRAWINGS } from '../drawings';
import { eventMutationMessage } from '../errors';
import { invalidateEvents } from '../queries';
import { ArtworkView } from './ArtworkView';
import { chosenArtwork } from './artwork';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_BYTES = 25 << 20;

/** Picks the drawing or image of one place. Nothing changes before Save; an uploaded image stays with the files. */
export function ArtworkDialog({
  event,
  files,
  place,
  onClose,
}: {
  event: Event;
  files: EventFile[];
  place: EventBannerPlace;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const current = chosenArtwork(event, files, place);
  const initial = !current ? 'default' : current.kind === 'image' ? current.file.id : current.drawing;
  const [value, setValue] = useState<string>(initial);
  const [refused, setRefused] = useState('');
  const images = files.filter((file) => IMAGE_TYPES.includes(file.contentType));
  const save = useMutation({
    mutationFn: () =>
      setEventBanner(event.id, place, {
        drawing: value in DRAWING_LABELS ? (value as EventDrawing) : null,
        eventFileId: images.some((file) => file.id === value) ? value : null,
        expectedVersion: event.version,
      }),
    onSuccess: async () => {
      await invalidateEvents(client);
      onClose();
    },
  });
  const upload = useMutation({
    mutationFn: (file: File) =>
      apiFetch<EventFile>(getUploadEventFileUrl(event.id), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Name': file.name,
          'X-File-Content-Type': file.type,
          'X-Event-File-Visibility': 'internal',
        },
        body: file,
      }),
    onSuccess: async (file) => {
      await invalidateEvents(client);
      setValue(file.id);
    },
  });
  const pending = save.isPending || upload.isPending;
  const close = useLatestCallback(() => {
    if (!pending) onClose();
    return false;
  });
  const choose = (file: File | undefined) => {
    if (!file) return;
    const problem = !IMAGE_TYPES.includes(file.type)
      ? 'Choose a JPEG, PNG, WebP or GIF image.'
      : file.size > MAX_BYTES
        ? 'The image is larger than 25 MiB.'
        : '';
    setRefused(problem);
    if (!problem) upload.mutate(file);
  };
  const error = refused || (upload.isError && eventMutationMessage(upload.error)) || '';
  const options = [
    { value: 'default', label: place === 'page' ? 'Same as in the overview' : 'Automatic', artwork: null },
    ...images.map((file) => ({
      value: file.id,
      label: file.originalFilename,
      artwork: { kind: 'image' as const, file },
    })),
    ...DRAWINGS.map((drawing) => ({
      value: drawing as string,
      label: DRAWING_LABELS[drawing],
      artwork: { kind: 'drawing' as const, drawing },
    })),
  ];

  return (
    <ComposedModal open onClose={close} size="lg" preventCloseOnClickOutside>
      <ModalHeader
        label={event.name}
        title={place === 'page' ? 'Banner on the event page' : 'Banner in the overview'}
      />
      <ModalBody hasScrollingContent>
        <Stack gap={5}>
          <div className="evw-upload">
            <p className="section-description">
              {place === 'page'
                ? 'Shown at the top of the event’s own page on the website.'
                : 'Shown in the list of events and on the home page of the website. Automatic picks a drawing that fits the title.'}
            </p>
            <FileUploaderButton
              buttonKind="tertiary"
              size="sm"
              labelText={upload.isPending ? 'Uploading…' : 'Upload image'}
              accept={IMAGE_TYPES}
              disabled={pending}
              disableLabelChanges
              onChange={(change: React.ChangeEvent<HTMLInputElement>) => choose(change.target.files?.[0])}
            />
          </div>
          {(error || save.isError) && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title={save.isError ? 'Banner not saved' : 'Image not uploaded'}
              subtitle={save.isError ? eventMutationMessage(save.error) : error}
            />
          )}
          <TileGroup
            legend="Drawing or image"
            name={`event-artwork-${place}`}
            valueSelected={value}
            onChange={(next) => setValue(String(next))}
            className="evw-choices"
          >
            {options.map((option) => (
              <RadioTile key={option.value} id={`event-artwork-${place}-${option.value}`} value={option.value}>
                {option.value === 'default' && place === 'page' ? (
                  <ArtworkView artwork={chosenArtwork(event, files, 'overview')} />
                ) : (
                  <ArtworkView artwork={option.artwork} />
                )}
                <span className="evw-choices__label">{option.label}</span>
              </RadioTile>
            ))}
          </TileGroup>
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button kind="secondary" disabled={pending} onClick={close}>
          Cancel
        </Button>
        <Button disabled={pending || value === initial} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </ModalFooter>
    </ComposedModal>
  );
}
