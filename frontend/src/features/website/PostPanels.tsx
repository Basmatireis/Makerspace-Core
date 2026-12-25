import { useRef } from 'react';
import { Button, InlineLoading, InlineNotification, TextInput } from '@carbon/react';
import { Image, TrashCan } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useWatch, type UseFormReturn } from 'react-hook-form';
import type { WebsiteColor } from '../../api/generated/models';
import { IMAGE_TYPES, imageUrl, uploadImageFile } from './imageUpload';
import { emptyText, errorMessage, isButtonTarget } from './model';
import type { Lang, PostValues } from './PostEditorPage';
import { websiteKeys } from './queries';

type PanelProps = { form: UseFormReturn<PostValues>; lang: Lang; readOnly: boolean };

/** The picture of a post, dropped or chosen here, with its description and credit. */
export function PictureField({ form, lang, readOnly, onUploaded }: PanelProps & { onUploaded: (id: string) => void }) {
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [imageId, alt] = useWatch({ control: form.control, name: ['imageId', 'imageAlt'] });
  const put = (id: string | null) => {
    form.setValue('imageId', id, { shouldDirty: true });
    form.setValue('imageAlt', emptyText(), { shouldDirty: true });
    form.setValue('imageCredit', '', { shouldDirty: true });
  };
  const upload = useMutation({
    mutationFn: uploadImageFile,
    onSuccess: async (image) => {
      onUploaded(image.id);
      // The list is refreshed first: saving reads the version of the picture from it.
      await queryClient.invalidateQueries({ queryKey: websiteKeys.images() });
      put(image.id);
    },
  });
  const take = (file?: File) => file && upload.mutate(file);
  return (
    <>
      {imageId && <img className="ws-picture" src={imageUrl(imageId)} alt="" />}
      {!readOnly && (
        <div className="ws-editor__bar">
          <button
            type="button"
            className="ws-drop"
            disabled={upload.isPending}
            onClick={() => input.current?.click()}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              take(event.dataTransfer.files[0]);
            }}
          >
            <Image size={20} />
            {imageId ? 'Replace picture' : 'Add a picture'}
          </button>
          {imageId && (
            <Button kind="ghost" size="md" renderIcon={TrashCan} onClick={() => put(null)}>
              Remove
            </Button>
          )}
          <input
            ref={input}
            type="file"
            hidden
            tabIndex={-1}
            aria-label="Picture file"
            accept={IMAGE_TYPES.join(',')}
            onChange={(event) => {
              take(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
        </div>
      )}
      {upload.isPending && <InlineLoading description={`Uploading ${upload.variables.name}…`} status="active" />}
      {upload.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Picture not uploaded"
          subtitle={errorMessage(upload.error)}
        />
      )}
      {imageId && (
        <>
          <Controller
            control={form.control}
            name="imageAlt"
            rules={{
              validate: (value) => value.de.trim() !== '' || value.en.trim() === '' || 'Enter it in German too',
            }}
            render={({ field, fieldState }) => (
              <TextInput
                id="post-picture-alt"
                labelText="What the picture shows"
                helperText="Read out to people who cannot see it"
                placeholder={lang === 'en' ? alt.de : ''}
                maxLength={300}
                readOnly={readOnly}
                invalid={fieldState.invalid}
                invalidText={fieldState.error?.message}
                ref={field.ref}
                value={field.value[lang]}
                onBlur={field.onBlur}
                onChange={(event) => field.onChange({ ...field.value, [lang]: event.target.value })}
              />
            )}
          />
          <TextInput
            id="post-picture-credit"
            labelText="Photo by"
            helperText="Empty: no credit"
            maxLength={150}
            readOnly={readOnly}
            {...form.register('imageCredit')}
          />
        </>
      )}
    </>
  );
}

/** The colours a post can have. They are data, so they are set inline. */
export function ColorSwatches({
  colors,
  value,
  readOnly,
  onChange,
}: {
  colors: readonly WebsiteColor[];
  value: string;
  readOnly: boolean;
  onChange: (id: string) => void;
}) {
  return (
    <fieldset className="ws-swatches">
      <legend className="cds--label">Colour</legend>
      {colors.map((color) => (
        <button
          key={color.id}
          type="button"
          aria-label={color.name}
          aria-pressed={color.id === value}
          disabled={readOnly}
          style={{ background: color.hex }}
          onClick={() => onChange(color.id)}
        />
      ))}
    </fieldset>
  );
}

/** The optional button under the text. */
export function ButtonPanel({ form, lang, readOnly }: PanelProps) {
  const [url, label] = useWatch({ control: form.control, name: ['linkUrl', 'linkLabel'] });
  return (
    <>
      <Controller
        control={form.control}
        name="linkUrl"
        rules={{
          validate: (value) =>
            !value.trim() || isButtonTarget(value.trim()) || 'Start with https://, mailto: or a single /',
        }}
        render={({ field, fieldState }) => (
          <TextInput
            id="post-link-url"
            labelText="Leads to"
            helperText="Empty: no button"
            placeholder="/kalender or https://…"
            maxLength={500}
            readOnly={readOnly}
            invalid={fieldState.invalid}
            invalidText={fieldState.error?.message}
            {...field}
            onChange={(event) => {
              field.onChange(event);
              if (!event.target.value.trim()) form.setValue('linkLabel', emptyText(), { shouldDirty: true });
            }}
          />
        )}
      />
      {url.trim() && (
        <Controller
          control={form.control}
          name="linkLabel"
          rules={{ validate: (value) => value.de.trim() !== '' || 'Enter the German text' }}
          render={({ field, fieldState }) => (
            <TextInput
              id="post-link-label"
              labelText="Text on it"
              placeholder={lang === 'en' ? label.de : 'Mehr dazu'}
              maxLength={100}
              readOnly={readOnly}
              invalid={fieldState.invalid && lang === 'de'}
              invalidText={fieldState.error?.message}
              ref={field.ref}
              value={field.value[lang]}
              onBlur={field.onBlur}
              onChange={(event) => field.onChange({ ...field.value, [lang]: event.target.value })}
            />
          )}
        />
      )}
    </>
  );
}
