import { useRef } from 'react';
import { Button, InlineLoading } from '@carbon/react';
import { Add, Image } from '@carbon/icons-react';
import { useMutation } from '@tanstack/react-query';
import { TONE_COLORS } from '../signage/announcementLook';
import { IMAGE_TYPES, uploadImageFile } from '../website/imageUpload';
import { TONES, type Look } from './model';

/** One row: the colour of the tone, an own colour and a picture. The last two count on the website and the screens. */
export function LookFields({
  look,
  problem,
  onChange,
}: {
  look: Pick<Look, 'tone' | 'color' | 'imageId'>;
  problem?: string;
  onChange: (change: Partial<Pick<Look, 'tone' | 'color' | 'imageId'>>) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const upload = useMutation({ mutationFn: uploadImageFile, onSuccess: (image) => onChange({ imageId: image.id }) });
  const failed = upload.isError ? upload.error.message || 'The image could not be uploaded.' : null;
  return (
    <div>
      <div className="an-look" role="group" aria-label="Colour and image">
        {TONES.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={!look.color && look.tone === id}
            style={{ background: TONE_COLORS[id] }}
            onClick={() => onChange({ tone: id, color: null })}
          />
        ))}
        <label
          className={look.color ? 'an-own an-own--set' : 'an-own'}
          title="Own colour"
          style={look.color ? { background: look.color } : undefined}
        >
          {!look.color && <Add />}
          <input
            type="color"
            aria-label="Own colour"
            value={look.color ?? TONE_COLORS[look.tone]}
            onChange={(event) => onChange({ color: event.target.value })}
          />
        </label>
        <span>{look.color ? 'Own colour' : TONES.find(({ id }) => id === look.tone)?.label}</span>
        {upload.isPending ? (
          <InlineLoading className="an-uploading" description="Uploading…" />
        ) : (
          <Button
            kind="ghost"
            size="sm"
            renderIcon={Image}
            onClick={() => (look.imageId ? onChange({ imageId: null }) : file.current?.click())}
          >
            {look.imageId ? 'Remove image' : 'Add image'}
          </Button>
        )}
        <input
          ref={file}
          hidden
          type="file"
          tabIndex={-1}
          accept={IMAGE_TYPES.join(',')}
          aria-label="Background image"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            if (chosen) upload.mutate(chosen);
            event.target.value = '';
          }}
        />
      </div>
      {(problem ?? failed) && (
        <p className="an-error" role="alert">
          {problem ?? failed}
        </p>
      )}
    </div>
  );
}
