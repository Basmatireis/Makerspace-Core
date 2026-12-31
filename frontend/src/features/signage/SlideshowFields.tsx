import { useState } from 'react';
import { Button, ContainedList, ContainedListItem, IconButton, NumberInput } from '@carbon/react';
import { ArrowDown, ArrowUp, Image, TrashCan } from '@carbon/icons-react';
import type { SignageSlideshowWidget } from '../../api/generated/models';
import { useLibrary } from '../media/library';
import { PickDialog } from '../media/PickDialog';
import { FolderOrSingle } from './FolderOrSingle';
import { clampInt } from './widgets';

const MAX_PICTURES = 50;

/** A slideshow of a folder, which follows it by itself, or of single pictures in an own order. */
export function SlideshowFields({
  widget,
  onChange,
}: {
  widget: SignageSlideshowWidget;
  onChange: (widget: SignageSlideshowWidget) => void;
}) {
  const { query, library } = useLibrary();
  const [picking, setPicking] = useState(false);
  const { mediaIds } = widget;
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
      <FolderOrSingle
        id="wf-slides"
        legend="Pictures"
        folderId={widget.folderId}
        hasSingle={mediaIds.length > 0}
        onFolder={(id) => onChange({ ...widget, folderId: id, mediaIds: [] })}
        onSingle={() => onChange(withPictures([]))}
      >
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
      </FolderOrSingle>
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
