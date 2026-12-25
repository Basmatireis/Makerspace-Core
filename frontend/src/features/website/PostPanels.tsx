import { useRef } from 'react';
import { Button, InlineLoading, InlineNotification, RadioButton, RadioButtonGroup, TextInput } from '@carbon/react';
import { Image, TrashCan } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useWatch, type UseFormReturn } from 'react-hook-form';
import type { WebsiteColor } from '../../api/generated/models';
import { IMAGE_TYPES, imageUrl, uploadImageFile } from './imageUpload';
import { emptyText, errorMessage, isButtonTarget } from './model';
import type { Lang, PostValues } from './PostEditorPage';
import { websiteKeys } from './queries';

type PanelProps = { form: UseFormReturn<PostValues>; lang: Lang; readOnly: boolean };

/** Shows a picture and uploads another one, dropped or chosen here. */
function PictureUpload({
  imageId,
  addLabel,
  readOnly,
  onUploaded,
  onChange,
}: {
  imageId: string | null;
  addLabel: string;
  readOnly: boolean;
  onUploaded: (id: string) => void;
  onChange: (id: string | null) => void;
}) {
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const upload = useMutation({
    mutationFn: uploadImageFile,
    onSuccess: async (image) => {
      onUploaded(image.id);
      // The list is refreshed first: saving reads the version of the picture from it.
      await queryClient.invalidateQueries({ queryKey: websiteKeys.images() });
      onChange(image.id);
    },
  });
  const take = (file?: File) => file && upload.mutate(file);
  return (
    <>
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
            {imageId ? 'Replace picture' : addLabel}
          </button>
          {imageId && (
            <Button kind="ghost" size="md" renderIcon={TrashCan} onClick={() => onChange(null)}>
              Remove
            </Button>
          )}
          <input
            ref={input}
            type="file"
            hidden
            tabIndex={-1}
            aria-label={`${addLabel}: file`}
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
    </>
  );
}

/** The picture of a post with its description and credit. */
export function PictureField({ form, lang, readOnly, onUploaded }: PanelProps & { onUploaded: (id: string) => void }) {
  const [imageId, alt] = useWatch({ control: form.control, name: ['imageId', 'imageAlt'] });
  const put = (id: string | null) => {
    form.setValue('imageId', id, { shouldDirty: true });
    form.setValue('imageAlt', emptyText(), { shouldDirty: true });
    form.setValue('imageCredit', '', { shouldDirty: true });
  };
  return (
    <>
      {imageId && <img className="ws-picture" src={imageUrl(imageId)} alt="" />}
      <PictureUpload
        imageId={imageId}
        addLabel="Add a picture"
        readOnly={readOnly}
        onUploaded={onUploaded}
        onChange={put}
      />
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

/** What the overview shows of a post: the same as its page, or something else. */
export function CoverField({
  form,
  readOnly,
  onUploaded,
}: Omit<PanelProps, 'lang'> & { onUploaded: (id: string) => void }) {
  const { control } = form;
  const [imageId, mode] = useWatch({ control, name: ['imageId', 'coverMode'] });
  return (
    <>
      <Controller
        control={control}
        name="coverMode"
        render={({ field }) => (
          <RadioButtonGroup
            legendText="Preview picture"
            name="post-cover"
            orientation="vertical"
            readOnly={readOnly}
            // Without a picture the page has the pattern already.
            valueSelected={!imageId && field.value === 'pattern' ? 'same' : field.value}
            onChange={(value) => {
              form.clearErrors('coverId');
              field.onChange(value);
            }}
          >
            <RadioButton id="post-cover-same" value="same" labelText="Same as on the page of the post" />
            {imageId ? <RadioButton id="post-cover-pattern" value="pattern" labelText="Pattern" /> : null}
            <RadioButton id="post-cover-image" value="image" labelText="Own picture" />
          </RadioButtonGroup>
        )}
      />
      {mode === 'image' && (
        <Controller
          control={control}
          name="coverId"
          rules={{
            validate: (value, values) =>
              values.coverMode !== 'image' ||
              value !== null ||
              'Add a picture for the overview or choose another option',
          }}
          render={({ field, fieldState }) => (
            <>
              <PictureUpload
                imageId={field.value}
                addLabel="Add a preview picture"
                readOnly={readOnly}
                onUploaded={onUploaded}
                onChange={(id) => {
                  form.clearErrors('coverId');
                  field.onChange(id);
                }}
              />
              {fieldState.error && (
                <p role="alert" className="ws-error">
                  {fieldState.error.message}
                </p>
              )}
            </>
          )}
        />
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
