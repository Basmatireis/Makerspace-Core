import { useState } from 'react';
import {
  Button,
  ContainedList,
  ContainedListItem,
  Dropdown,
  IconButton,
  NumberInput,
  RadioButton,
  RadioButtonGroup,
} from '@carbon/react';
import { ArrowDown, ArrowUp, Image, TrashCan } from '@carbon/icons-react';
import type { SignageSlideshowWidget } from '../../api/generated/models';
import { useLibrary } from '../media/library';
import { Thumb } from '../media/parts';
import { PickDialog } from '../media/PickDialog';
import { clampInt } from './widgets';

const MAX_PICTURES = 50;
// The most a folder shows; the server leaves out the rest.
const MAX_FOLDER_PICTURES = 100;

/** A slideshow of a folder, which follows it by itself, or of single pictures in an own order. */
export function SlideshowFields({
  widget,
  onChange,
}: {
  widget: SignageSlideshowWidget;
  onChange: (widget: SignageSlideshowWidget) => void;
}) {
  const { query, library } = useLibrary();
  // Choosing "a folder" shows the folder list before one is chosen; the widget changes with the choice.
  const [wantsFolder, setWantsFolder] = useState(Boolean(widget.folderId));
  const [picking, setPicking] = useState(false);
  const { mediaIds, folderId } = widget;
  const fromFolder = Boolean(folderId) || (wantsFolder && mediaIds.length === 0);
  const places = library.places();
  const folder = places.find((place) => place.id === folderId) ?? null;
  const pictures = folderId ? library.inside(folderId).filter((item) => item.kind === 'image') : [];
  const withFolder = (id: string): SignageSlideshowWidget => ({ ...widget, folderId: id, mediaIds: [] });
  const withPictures = (ids: readonly string[]): SignageSlideshowWidget => {
    const next = { ...widget, mediaIds: [...ids] };
    delete next.folderId;
    return next;
  };
  const move = (index: number, direction: -1 | 1) => {
    const next = [...mediaIds];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    onChange(withPictures(next));
  };

  return (
    <>
      <RadioButtonGroup
        name="wf-slides-from"
        legendText="Pictures"
        orientation="vertical"
        valueSelected={fromFolder ? 'folder' : 'single'}
        onChange={(value) => {
          setWantsFolder(value === 'folder');
          if (value === 'single' ? folderId : mediaIds.length) onChange(withPictures([]));
        }}
      >
        <RadioButton id="wf-slides-folder" value="folder" labelText="From a folder" />
        <RadioButton id="wf-slides-single" value="single" labelText="Single pictures" />
      </RadioButtonGroup>
      {fromFolder ? (
        <>
          <Dropdown
            id="wf-slides-folder-id"
            titleText="Folder"
            label={query.isPending ? 'Loading Media…' : 'Choose a folder'}
            items={places}
            itemToString={(place) => place?.name ?? ''}
            // Null keeps the Dropdown controlled when nothing is chosen; its typings only allow undefined.
            selectedItem={folder as { id: string; name: string }}
            helperText={query.isSuccess && places.length === 0 ? 'Create a folder under Media first.' : undefined}
            invalid={Boolean(folderId) && query.isSuccess && !folder}
            invalidText="This folder no longer exists. Choose another."
            onChange={({ selectedItem }) => selectedItem && onChange(withFolder(selectedItem.id))}
          />
          {pictures.length > 0 && (
            <ul className="md-strip" aria-label="Pictures of the folder">
              {pictures.slice(0, MAX_FOLDER_PICTURES).map((item) => (
                <li key={item.id} title={item.name}>
                  <Thumb item={item} />
                </li>
              ))}
            </ul>
          )}
          {folder && (
            <p className="sg-secondary">
              {pictures.length === 0
                ? 'No pictures in this folder yet. '
                : pictures.length > MAX_FOLDER_PICTURES
                  ? `The first ${MAX_FOLDER_PICTURES} of ${pictures.length} pictures by name. `
                  : 'All pictures of this folder by name. '}
              When they change under Media, the displays follow by themselves, without publishing again.
            </p>
          )}
        </>
      ) : (
        <>
          <ContainedList label="Slides" kind="on-page" isInset>
            {mediaIds.length === 0 && <ContainedListItem>No slides yet</ContainedListItem>}
            {mediaIds.map((mediaId, index) => (
              <ContainedListItem key={`${mediaId}-${index}`}>
                <div className="sg-slide-row">
                  <span className="sg-slide-row__name">
                    {library.items.find((item) => item.id === mediaId)?.name ??
                      (query.isPending ? 'Loading…' : 'Removed media')}
                  </span>
                  <IconButton
                    label="Move up"
                    kind="ghost"
                    size="sm"
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp />
                  </IconButton>
                  <IconButton
                    label="Move down"
                    kind="ghost"
                    size="sm"
                    disabled={index === mediaIds.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown />
                  </IconButton>
                  <IconButton
                    label="Remove slide"
                    kind="ghost"
                    size="sm"
                    onClick={() => onChange(withPictures(mediaIds.filter((_, at) => at !== index)))}
                  >
                    <TrashCan />
                  </IconButton>
                </div>
              </ContainedListItem>
            ))}
          </ContainedList>
          <Button kind="tertiary" size="sm" renderIcon={Image} onClick={() => setPicking(true)}>
            Choose pictures
          </Button>
        </>
      )}
      <NumberInput
        id="wf-seconds"
        label="Seconds per slide"
        min={3}
        max={3600}
        value={widget.seconds}
        onChange={(_, { value }) => {
          const next = clampInt(value, 3, 3600);
          if (next !== null) onChange({ ...widget, seconds: next });
        }}
      />
      {picking && (
        <PickDialog
          title="Pictures of the slideshow"
          multiple
          max={MAX_PICTURES}
          chosen={mediaIds}
          onDone={(ids) => onChange(withPictures(ids))}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}
