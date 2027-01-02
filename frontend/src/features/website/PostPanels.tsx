import { useState } from 'react';
import { Button, RadioButton, RadioButtonGroup, TextInput } from '@carbon/react';
import { Image, TrashCan } from '@carbon/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useWatch, type UseFormReturn } from 'react-hook-form';
import type { WebsiteColor } from '../../api/generated/models';
import { mediaQuery, useMediaUrl } from '../media/library';
import { PickDialog } from '../media/PickDialog';
import { useMediaUpload } from '../media/UploadButton';
import { emptyText, isButtonTarget, textDraft, useWebsiteRights } from './model';
import type { Lang, PostValues } from './PostEditorPage';

type PanelProps = { form: UseFormReturn<PostValues>; lang: Lang; readOnly: boolean };

/** Chooses a picture from Media, where a new one is uploaded too. */
function PictureChoice({
  imageId,
  addLabel,
  readOnly,
  onChange,
}: {
  imageId: string | null;
  addLabel: string;
  readOnly: boolean;
  onChange: (id: string | null) => void;
}) {
  const [picking, setPicking] = useState(false);
  const upload = useMediaUpload('image', ([item]) => onChange(item.id));
  if (readOnly) return null;
  return (
    <>
      <div className="ws-editor__bar">
        <button
          type="button"
          className="ws-drop"
          disabled={upload.progress !== null}
          onClick={() => setPicking(true)}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            void upload.start([...event.dataTransfer.files].slice(0, 1), null);
          }}
        >
          <Image size={20} />
          {upload.progress ?? (imageId ? 'Replace picture' : addLabel)}
        </button>
        {imageId && (
          <Button kind="ghost" size="md" renderIcon={TrashCan} onClick={() => onChange(null)}>
            Remove
          </Button>
        )}
      </div>
      {picking && (
        <PickDialog
          title={addLabel}
          chosen={imageId ? [imageId] : []}
          onDone={([id]) => id !== imageId && onChange(id)}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}

const USED_ELSEWHERE = 'The website uses this picture elsewhere too, so changing it needs the right to publish';

/** The picture of a post with its description and credit. */
export function PictureField({ form, lang, readOnly, postId }: PanelProps & { postId?: string }) {
  const [imageId, alt] = useWatch({ control: form.control, name: ['imageId', 'imageAlt'] });
  const imageUrl = useMediaUrl();
  const queryClient = useQueryClient();
  const { canPublish } = useWebsiteRights();
  const items = useQuery(mediaQuery()).data?.items;
  // Description and credit show wherever the picture does, and somewhere else they may be public already.
  const elsewhere =
    !canPublish &&
    items
      ?.find((entry) => entry.id === imageId)
      ?.uses.some(({ kind, id }) => id !== postId && ['post', 'color', 'announcement'].includes(kind));
  const put = (id: string | null) => {
    // Description and credit belong to the picture, so another one brings its own.
    const item = queryClient.getQueryData(mediaQuery().queryKey)?.items.find((entry) => entry.id === id);
    form.setValue('imageId', id, { shouldDirty: true });
    form.setValue('imageAlt', textDraft(item?.alt), { shouldDirty: true });
    form.setValue('imageCredit', item?.credit ?? '', { shouldDirty: true });
  };
  return (
    <>
      {imageId && <img className="ws-picture" src={imageUrl(imageId)} alt="" />}
      <PictureChoice imageId={imageId} addLabel="Add a picture" readOnly={readOnly} onChange={put} />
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
                helperText={elsewhere ? USED_ELSEWHERE : 'Read out to people who cannot see it'}
                placeholder={lang === 'en' ? alt.de : ''}
                maxLength={300}
                readOnly={readOnly || elsewhere}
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
            helperText={elsewhere ? USED_ELSEWHERE : 'Empty: no credit'}
            maxLength={150}
            readOnly={readOnly || elsewhere}
            {...form.register('imageCredit')}
          />
        </>
      )}
    </>
  );
}

/** What the overview shows of a post: the same as its page, or something else. */
export function CoverField({ form, readOnly }: Omit<PanelProps, 'lang'>) {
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
            <RadioButton id="post-cover-same" value="same" labelText="Same as on the page of the article" />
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
              <PictureChoice
                imageId={field.value}
                addLabel="Add a preview picture"
                readOnly={readOnly}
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
