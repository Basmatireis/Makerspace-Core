import { useRef, type ReactNode } from 'react';
import {
  Button,
  Dropdown,
  InlineLoading,
  InlineNotification,
  Layer,
  Link as CarbonLink,
  ListItem,
  Modal,
  Tag,
  TextArea,
  TextInput,
  Tile,
  UnorderedList,
} from '@carbon/react';
import { Upload } from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { Link } from 'react-router-dom';
import type { WebsiteColor } from '../../api/generated/models';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { ErrorState, InlineLoadingState } from '../../app/PageState';
import { IMAGE_TYPES, imageUrl, uploadImageFile } from './imageUpload';
import {
  errorMessage,
  inUseReferences,
  isButtonTarget,
  isStaleWrite,
  referenceOf,
  useWebsiteRights,
  type Status,
  type TextDraft,
} from './model';
import { imagesQuery, websiteKeys } from './queries';

/** Loading and error states of one query; renders its children once data exists. */
export function QueryBoundary({
  query,
  label,
  children,
}: {
  query: Pick<UseQueryResult, 'data' | 'isPending' | 'error' | 'refetch'>;
  label: string;
  children: ReactNode;
}) {
  if (query.isPending) return <InlineLoadingState label={`Loading ${label}`} />;
  // A failed refetch keeps showing what is there; replacing an open form by an error would lose the edits.
  if (query.data === undefined)
    return (
      <ErrorState
        message={errorMessage(query.error, `The ${label} could not be loaded.`)}
        onRetry={() => void query.refetch()}
      />
    );
  return <>{children}</>;
}

/** A block of an editor page. The layer gives its fields a colour that stands out from the tile. */
export function Panel({ children }: { children: ReactNode }) {
  return (
    <Tile>
      <Layer className="ws-stack">{children}</Layer>
    </Tile>
  );
}

export function StatusTag({ status }: { status: Status }) {
  return (
    <span className="ws-inline">
      <Tag type={status.type} size="sm">
        {status.label}
      </Tag>
      {status.detail && <span className="ws-secondary">{status.detail}</span>}
    </span>
  );
}

/** Says why the entry on screen cannot be edited. */
export function PublishRightNote() {
  return (
    <InlineNotification
      kind="info"
      lowContrast
      hideCloseButton
      title="Read only"
      subtitle="This is public on the website. Changing it needs the permission to publish on the website."
    />
  );
}

/** The error of a save. An outdated version offers to load the current one, which drops the edits on screen. */
export function SaveError({ error, onReload }: { error: unknown; onReload?: () => void }) {
  if (!error) return null;
  const stale = isStaleWrite(error);
  return (
    <div className="ws-stack ws-stack--tight">
      <InlineNotification
        kind="error"
        lowContrast
        hideCloseButton
        title="Not saved"
        subtitle={
          stale ? 'Somebody else changed this in the meantime. Load the current version first.' : errorMessage(error)
        }
      />
      {stale && onReload && (
        <Button kind="tertiary" size="sm" onClick={onReload}>
          Load current version
        </Button>
      )}
    </div>
  );
}

type TextPairProps<Values extends FieldValues> = {
  control: Control<Values>;
  /** A field of type TextDraft. */
  name: FieldPath<Values>;
  id: string;
  label: string;
  maxLength: number;
  rows?: number;
  required?: boolean;
  helperText?: string;
  readOnly?: boolean;
};

/** A text in German and, optionally, English, side by side. */
export function TextPair<Values extends FieldValues>({
  control,
  name,
  id,
  label,
  maxLength,
  rows,
  required = false,
  helperText,
  readOnly,
}: TextPairProps<Values>) {
  return (
    <Controller
      control={control}
      name={name}
      rules={{
        validate: (value: TextDraft) =>
          value.de.trim() !== '' || (!required && value.en.trim() === '') || 'Enter the German text',
      }}
      render={({ field, fieldState }) => {
        const value = field.value as TextDraft;
        const shared = { maxLength, readOnly, onBlur: field.onBlur };
        const german = {
          ...shared,
          ref: field.ref,
          id: `${id}-de`,
          labelText: `${label} (German)`,
          lang: 'de',
          helperText,
          value: value.de,
          invalid: fieldState.invalid,
          invalidText: fieldState.error?.message,
          onChange: (event: { target: { value: string } }) => field.onChange({ ...value, de: event.target.value }),
        };
        const english = {
          ...shared,
          id: `${id}-en`,
          labelText: `${label} (English, optional)`,
          lang: 'en',
          value: value.en,
          onChange: (event: { target: { value: string } }) => field.onChange({ ...value, en: event.target.value }),
        };
        return (
          <div className="ws-form-row">
            {rows ? <TextArea rows={rows} {...german} /> : <TextInput {...german} />}
            {rows ? <TextArea rows={rows} {...english} /> : <TextInput {...english} />}
          </div>
        );
      }}
    />
  );
}

/** The optional button of a post or notice: its text in two languages and where it leads. */
export function ButtonFields<Values extends FieldValues>({
  control,
  id,
  label,
  target,
  readOnly,
}: {
  control: Control<Values>;
  id: string;
  label: FieldPath<Values>;
  target: FieldPath<Values>;
  readOnly?: boolean;
}) {
  return (
    <div className="ws-stack">
      <TextPair
        control={control}
        name={label}
        id={`${id}-label`}
        label="Button text"
        maxLength={100}
        readOnly={readOnly}
        helperText="Leave empty for no button"
      />
      <Controller
        control={control}
        name={target}
        rules={{
          validate: (value: string, values) => {
            const text = (values as Record<string, TextDraft>)[label];
            if (value.trim() === '') return text.de.trim() === '' || 'Enter where the button leads';
            if (text.de.trim() === '') return 'Enter a button text too, or clear the link';
            return isButtonTarget(value.trim()) || 'Start with https://, mailto: or a single /';
          },
        }}
        render={({ field, fieldState }) => (
          <TextInput
            id={`${id}-url`}
            labelText="Button link"
            helperText="https:// address, mailto: address, or a page of the website such as /material"
            maxLength={500}
            readOnly={readOnly}
            invalid={fieldState.invalid}
            invalidText={fieldState.error?.message}
            {...field}
            value={field.value as string}
          />
        )}
      />
    </div>
  );
}

type ColorEntry = { id: string | null; label: string; hex: string | null };

/** Picks a banner colour. `random` (for something new) offers leaving the choice to the server. */
export function ColorSelect({
  id,
  colors,
  value,
  random,
  readOnly,
  onChange,
}: {
  id: string;
  colors: readonly WebsiteColor[];
  value: string | null;
  random: boolean;
  readOnly?: boolean;
  onChange: (id: string | null) => void;
}) {
  const entries: ColorEntry[] = [
    ...(random ? [{ id: null, label: 'Random colour', hex: null }] : []),
    ...colors.map((color) => ({ id: color.id, label: color.name, hex: color.hex })),
  ];
  return (
    <Dropdown<ColorEntry>
      id={id}
      titleText="Banner colour"
      label="Choose a colour"
      helperText="Fills the banner when there is no banner image"
      items={entries}
      readOnly={readOnly}
      itemToString={(entry) => entry?.label ?? ''}
      itemToElement={(entry) => (
        <span className="ws-inline">
          {entry.hex && <Swatch hex={entry.hex} />}
          {entry.label}
        </span>
      )}
      selectedItem={entries.find((entry) => entry.id === value) ?? entries[0]}
      onChange={({ selectedItem }) => onChange(selectedItem?.id ?? null)}
    />
  );
}

/** A colour sample. The colour is data, so it is set inline. */
export function Swatch({ hex }: { hex: string }) {
  return <span className="ws-swatch" style={{ background: hex }} aria-hidden="true" />;
}

type ImageEntry = { id: string | null; label: string };

/** Picks an image of the website or uploads a new one, with a thumbnail of the chosen one. */
export function ImagePicker({
  id,
  label,
  value,
  helperText,
  readOnly = false,
  onChange,
}: {
  id: string;
  label: string;
  value: string | null;
  helperText?: string;
  readOnly?: boolean;
  onChange: (id: string | null) => void;
}) {
  const { canManage } = useWebsiteRights();
  const queryClient = useQueryClient();
  const images = useQuery(imagesQuery());
  const input = useRef<HTMLInputElement>(null);
  const upload = useMutation({
    mutationFn: uploadImageFile,
    onSuccess: async (image) => {
      // The list is refreshed first, so that the new image is among the choices when it becomes the chosen one.
      await queryClient.invalidateQueries({ queryKey: websiteKeys.images() });
      onChange(image.id);
    },
  });
  const entries: ImageEntry[] = [
    { id: null, label: 'None' },
    ...(images.data?.items ?? []).map((image) => ({ id: image.id, label: image.name })),
  ];
  return (
    <div className="ws-image-picker">
      <div className="ws-image-picker__row">
        <Dropdown<ImageEntry>
          id={id}
          titleText={label}
          label={images.isPending ? 'Loading images…' : 'Choose an image'}
          helperText={helperText}
          items={entries}
          itemToString={(entry) => entry?.label ?? ''}
          selectedItem={entries.find((entry) => entry.id === value) ?? entries[0]}
          readOnly={readOnly}
          disabled={upload.isPending}
          onChange={({ selectedItem }) => onChange(selectedItem?.id ?? null)}
        />
        {canManage && !readOnly && (
          <Button
            kind="tertiary"
            size="md"
            renderIcon={Upload}
            disabled={upload.isPending}
            aria-label={`Upload image: ${label}`}
            onClick={() => input.current?.click()}
          >
            Upload
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        hidden
        tabIndex={-1}
        aria-label={`Image file: ${label}`}
        accept={IMAGE_TYPES.join(',')}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) upload.mutate(file);
          event.target.value = '';
        }}
      />
      {upload.isPending && <InlineLoading description={`Uploading ${upload.variables.name}…`} status="active" />}
      {upload.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Image not uploaded"
          subtitle={errorMessage(upload.error)}
        />
      )}
      {value && <img className="ws-image-picker__preview" src={imageUrl(value)} alt="" loading="lazy" />}
    </div>
  );
}

/** Deletes one entry. When something still uses it, the dialog lists what instead. */
export function DeleteDialog({
  title,
  children,
  mutation,
  onClose,
}: {
  title: string;
  children: ReactNode;
  mutation: { isPending: boolean; error: unknown; mutate: () => void };
  onClose: () => void;
}) {
  const references = inUseReferences(mutation.error);
  if (references)
    return (
      <Modal open passiveModal modalHeading="Still in use" onRequestClose={onClose}>
        <p className="ws-paragraph">Choose something else there first, then delete it here.</p>
        <UnorderedList>
          {references.map((reference) => (
            <ListItem key={`${reference.kind}-${reference.id}`}>
              <CarbonLink as={Link} to={referenceOf(reference).href(reference.id)} onClick={onClose}>
                {reference.name}
              </CarbonLink>
              <span className="ws-secondary"> · {referenceOf(reference).label}</span>
            </ListItem>
          ))}
        </UnorderedList>
      </Modal>
    );
  return (
    <DestructiveActionDialog
      open
      title={title}
      fate="permanent"
      confirmLabel="Delete"
      pending={mutation.isPending}
      error={mutation.error ? errorMessage(mutation.error) : undefined}
      onConfirm={() => mutation.mutate()}
      onClose={onClose}
    >
      {children}
    </DestructiveActionDialog>
  );
}
