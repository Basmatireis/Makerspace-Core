/* eslint-disable react-refresh/only-export-components -- the button and its hook belong together */
import { useRef, useState } from 'react';
import { Button, InlineLoading } from '@carbon/react';
import { Upload } from '@carbon/icons-react';
import type { MediaItem } from '../../api/generated/models';
import { useNotify } from '../../app/toasts';
import { errorMessage, useRefreshMedia } from './library';
import { uploadMediaFile } from './upload';
import { contentTypeOf, FONT_TYPES, IMAGE_TYPES, validateUpload, VIDEO_TYPES } from './uploadValidation';

export type UploadKind = MediaItem['kind'] | 'all';
const TYPES: Record<UploadKind, readonly string[]> = {
  image: IMAGE_TYPES,
  video: VIDEO_TYPES,
  font: [...FONT_TYPES, '.woff2'],
  all: [...IMAGE_TYPES, ...VIDEO_TYPES, ...FONT_TYPES, '.woff2'],
};
const WANTED = { image: 'Use JPG, PNG or WebP', video: 'Use MP4', font: 'Use WOFF2', all: '' };

/** Uploads files one after the other into a folder and says which ones did not work and why. */
export function useMediaUpload(kind: UploadKind, onUploaded: (items: MediaItem[], folder: string | null) => void) {
  const notify = useNotify();
  const refresh = useRefreshMedia();
  const [progress, setProgress] = useState<string | null>(null);
  const start = async (files: readonly File[], folder: string | null) => {
    if (files.length === 0) return;
    if (progress) {
      notify({ kind: 'error', title: 'Not uploaded', subtitle: 'Wait until the current upload is done.' });
      return;
    }
    const done: MediaItem[] = [];
    const failed: string[] = [];
    for (const [index, file] of files.entries()) {
      setProgress(files.length === 1 ? `Uploading ${file.name}` : `Uploading ${index + 1} of ${files.length}`);
      const problem =
        kind !== 'all' && !TYPES[kind].includes(contentTypeOf(file)) ? WANTED[kind] : validateUpload(file);
      try {
        if (problem) throw new Error(problem);
        done.push(await uploadMediaFile(file, folder));
      } catch (error) {
        failed.push(`${file.name}: ${errorMessage(error, 'The upload failed')}`);
      }
    }
    // The list is refreshed first, so that the new files are there when they are chosen.
    if (done.length) await refresh();
    setProgress(null);
    if (failed.length)
      notify({
        kind: 'error',
        title: failed.length === 1 ? 'File not uploaded' : `${failed.length} files not uploaded`,
        subtitle: failed.join('. '),
      });
    if (done.length) onUploaded(done, folder);
  };
  return { progress, start };
}

export function UploadButton({
  kind,
  upload,
  folder,
  label = 'Upload',
  tertiary = false,
}: {
  kind: UploadKind;
  upload: ReturnType<typeof useMediaUpload>;
  folder: string | null;
  label?: string;
  tertiary?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  if (upload.progress) return <InlineLoading className="md-uploading" description={upload.progress} />;
  return (
    <>
      <Button
        kind={tertiary ? 'tertiary' : 'primary'}
        size={tertiary ? 'md' : undefined}
        renderIcon={Upload}
        onClick={() => input.current?.click()}
      >
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-label={`${label}: files`}
        accept={TYPES[kind].join(',')}
        onChange={(event) => {
          void upload.start([...(event.target.files ?? [])], folder);
          event.target.value = '';
        }}
      />
    </>
  );
}
