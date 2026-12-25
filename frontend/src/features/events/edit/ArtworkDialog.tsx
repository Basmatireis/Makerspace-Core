import {
  Button,
  ComposedModal,
  FileUploaderButton,
  InlineNotification,
  ModalBody,
  ModalFooter,
  ModalHeader,
  RadioButton,
  RadioButtonGroup,
  RadioTile,
  Stack,
  TileGroup,
} from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getUploadEventFileUrl, setEventBanner } from '../../../api/generated/events/events';
import type { Event, EventBannerPlace, EventDrawing, EventFile } from '../../../api/generated/models';
import { apiFetch } from '../../../api/http-client';
import { ColorPicker } from '../../../app/ColorPicker';
import { useLatestCallback } from '../../../app/useLatestCallback';
import { DRAWING_LABELS, DRAWINGS } from '../drawings';
import { eventMutationMessage } from '../errors';
import { invalidateEvents } from '../queries';
import { ArtworkView } from './ArtworkView';
import {
  chosenArtwork,
  colours,
  DARK_TEXT,
  eventImageQueryOptions,
  hardToRead,
  luminanceOf,
  measureImage,
  textOn,
  textOnImage,
  WHITE_TEXT,
} from './artwork';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_BYTES = 25 << 20;
const isOwn = (color: string | null) => color !== null && color !== WHITE_TEXT && color !== DARK_TEXT;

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
  const initialColor = (place === 'page' && current?.kind === 'image' && current.file.bannerTextColor) || null;
  // Whether the image stands behind the text, and the text colour picked for it; null is the one that suits it.
  const [filled, setFilled] = useState(current?.kind !== 'image' || initialColor !== null);
  const [picked, setPicked] = useState(initialColor);
  const initialBox = (initialColor && current?.kind === 'image' && current.file.bannerBackgroundColor) || null;
  // Colour of the box behind the text; null for text right on the image.
  const [box, setBox] = useState(initialBox);
  const [own, setOwn] = useState(isOwn(initialColor));
  const [refused, setRefused] = useState('');
  const images = files.filter((file) => IMAGE_TYPES.includes(file.contentType));
  const image = place === 'page' ? images.find((file) => file.id === value) : undefined;
  const look = colours(event);
  const points = useQuery({
    queryKey: ['event-image-light', image?.id, look.backgroundColor],
    queryFn: async () => measureImage(await client.fetchQuery(eventImageQueryOptions(image!)), look.backgroundColor),
    enabled: Boolean(image) && filled,
    staleTime: Infinity,
    retry: false,
  });
  const textColor = picked ?? (box ? textOn(box) : points.data ? textOnImage(points.data) : look.color);
  const poor = box
    ? hardToRead([luminanceOf(box)], textColor, 4.5) > 0
    : hardToRead(points.data ?? [], textColor) > 0.25;
  const sentColor = image && filled ? textColor : null;
  const sentBox = sentColor && box;
  const unchanged = value === initial && sentColor === initialColor && sentBox === initialBox;
  const select = (next: string) => {
    setValue(next);
    setFilled(next !== initial || current?.kind !== 'image' || initialColor !== null);
    setPicked(next === initial ? initialColor : null);
    setOwn(next === initial && isOwn(initialColor));
    setBox(next === initial ? initialBox : null);
  };
  const save = useMutation({
    mutationFn: () =>
      setEventBanner(event.id, place, {
        drawing: value in DRAWING_LABELS ? (value as EventDrawing) : null,
        eventFileId: images.some((file) => file.id === value) ? value : null,
        textColor: sentColor,
        backgroundColor: sentBox,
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
      select(file.id);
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
                ? 'Shown at the top of the event’s own page on the website. An image can fill it completely, best at 2400 × 1000 pixels or more; phones show its middle.'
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
          {image && (
            <div className="evw-image">
              <div
                className={`evw-site evw-site--page${filled ? ' evw-site--filled' : ''}`}
                style={{ ...look, ...(filled && { color: textColor }) }}
                aria-hidden="true"
              >
                <div
                  className={`evw-site__text${sentBox ? ' evw-site__text--box' : ''}`}
                  style={sentBox ? { background: sentBox } : undefined}
                >
                  <h3>{event.publicTitle || event.name}</h3>
                </div>
                <ArtworkView artwork={{ kind: 'image', file: image }} />
              </div>
              <Stack gap={5}>
                <RadioButtonGroup
                  legendText="Image"
                  name="event-artwork-fill"
                  orientation="vertical"
                  valueSelected={filled ? 'fill' : 'beside'}
                  onChange={(next) => setFilled(next === 'fill')}
                >
                  <RadioButton id="event-artwork-fill" value="fill" labelText="Fills the whole banner" />
                  <RadioButton id="event-artwork-beside" value="beside" labelText="Beside the text" />
                </RadioButtonGroup>
                {filled && (
                  <div className="evw-text-color">
                    <RadioButtonGroup
                      legendText="Text colour"
                      name="event-artwork-text"
                      orientation="vertical"
                      valueSelected={own ? 'own' : textColor}
                      onChange={(next) => {
                        setOwn(next === 'own');
                        setPicked(next === 'own' ? textColor : String(next));
                      }}
                    >
                      <RadioButton id="event-artwork-text-white" value={WHITE_TEXT} labelText="White" />
                      <RadioButton id="event-artwork-text-dark" value={DARK_TEXT} labelText="Dark" />
                      <RadioButton id="event-artwork-text-own" value="own" labelText="Own colour" />
                    </RadioButtonGroup>
                    {own && <ColorPicker label="Text colour" value={textColor} onChange={setPicked} />}
                  </div>
                )}
                {filled && (
                  <div className="evw-text-color">
                    <RadioButtonGroup
                      legendText="Text background"
                      name="event-artwork-box"
                      orientation="vertical"
                      valueSelected={box ? 'box' : 'none'}
                      onChange={(next) => setBox(next === 'box' ? look.backgroundColor : null)}
                    >
                      <RadioButton id="event-artwork-box-none" value="none" labelText="None" />
                      <RadioButton id="event-artwork-box" value="box" labelText="Colour" />
                    </RadioButtonGroup>
                    {box && <ColorPicker label="Text background" value={box} onChange={setBox} />}
                  </div>
                )}
              </Stack>
              {filled && poor && (
                <InlineNotification
                  kind="warning"
                  lowContrast
                  hideCloseButton
                  title="Text may be hard to read"
                  subtitle={
                    box
                      ? 'The text colour is close to the colour behind it.'
                      : 'Much of the image behind the text is close to this text colour. A text background helps.'
                  }
                />
              )}
            </div>
          )}
          <TileGroup
            legend="Drawing or image"
            name={`event-artwork-${place}`}
            valueSelected={value}
            onChange={(next) => select(String(next))}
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
        <Button
          disabled={pending || unchanged || (sentColor !== null && points.isLoading)}
          onClick={() => save.mutate()}
        >
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </ModalFooter>
    </ComposedModal>
  );
}
