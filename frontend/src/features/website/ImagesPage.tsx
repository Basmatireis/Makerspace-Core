import './styles.scss';
import { useRef, useState } from 'react';
import {
  Button,
  ClickableTile,
  IconButton,
  InlineLoading,
  InlineNotification,
  Modal,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  Tab,
  TabList,
  TabPanel,
  TabPanels,
  Tabs,
  TextInput,
} from '@carbon/react';
import { Add, Edit, TrashCan, Upload } from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import type { WebsiteColor, WebsiteImage } from '../../api/generated/models';
import {
  createWebsiteColor,
  deleteWebsiteColor,
  deleteWebsiteImage,
  updateWebsiteColor,
  updateWebsiteImage,
} from '../../api/generated/website/website';
import { ColorFieldRow, ColorPicker } from '../../app/ColorPicker';
import { formatFileSize } from '../../app/fileSize';
import { PageShell } from '../../app/PageShell';
import { EmptyState } from '../../app/PageState';
import { RowActions } from '../../app/RowActions';
import { IMAGE_TYPES, imageUrl, uploadImageFile } from './imageUpload';
import {
  errorMessage,
  optionalLine,
  optionalTextRequest,
  textDraft,
  useReturnFocus,
  useWebsiteRights,
  type TextDraft,
} from './model';
import { DeleteDialog, ImagePicker, QueryBoundary, SaveError, Swatch, TextPair } from './parts';
import { colorsQuery, imagesQuery, websiteKeys } from './queries';

/** Images and banner colours of the website; the tab is in the address. */
export function ImagesPage() {
  const [params, setParams] = useSearchParams();
  const colours = params.get('tab') === 'colours';
  return (
    <PageShell title="Images & colours" width="wide" breadcrumbs={[{ label: 'Website' }]}>
      <Tabs
        selectedIndex={colours ? 1 : 0}
        onChange={({ selectedIndex }) => setParams(selectedIndex === 1 ? { tab: 'colours' } : {}, { replace: true })}
      >
        <TabList aria-label="Images and colours">
          <Tab>Images</Tab>
          <Tab>Colours</Tab>
        </TabList>
        <TabPanels>
          <TabPanel>{!colours && <ImagesTab />}</TabPanel>
          <TabPanel>{colours && <ColorsTab />}</TabPanel>
        </TabPanels>
      </Tabs>
    </PageShell>
  );
}

function ImagesTab() {
  const { canManage } = useWebsiteRights();
  const queryClient = useQueryClient();
  const images = useQuery(imagesQuery());
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<WebsiteImage | null>(null);
  const items = images.data?.items ?? [];
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const failed: string[] = [];
      for (const file of files) {
        try {
          await uploadImageFile(file);
        } catch (error) {
          failed.push(`${file.name}: ${errorMessage(error)}`);
        }
      }
      if (failed.length > 0) throw new Error(failed.join(' '));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: websiteKeys.images() }),
  });
  const uploadButton = canManage ? (
    <Button renderIcon={Upload} disabled={upload.isPending} onClick={() => input.current?.click()}>
      Upload images
    </Button>
  ) : undefined;
  return (
    <div className="ws-stack">
      <p className="ws-intro">
        JPG, PNG or WebP up to 20 MB. The place and camera details stored in a photo are removed when you upload it.
      </p>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-label="Image files"
        accept={IMAGE_TYPES.join(',')}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          if (files.length > 0) upload.mutate(files);
          event.target.value = '';
        }}
      />
      {items.length > 0 && <div>{uploadButton}</div>}
      {upload.isPending && <InlineLoading description="Uploading…" status="active" />}
      {upload.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Not everything was uploaded"
          subtitle={errorMessage(upload.error)}
        />
      )}
      <QueryBoundary query={images} label="images">
        {items.length === 0 ? (
          <EmptyState
            title="No images yet"
            description="Upload images for banners, covers and devices."
            action={uploadButton}
          />
        ) : (
          <div className="ws-tiles">
            {items.map((image) => (
              <ClickableTile key={image.id} role="button" className="ws-image-tile" onClick={() => setOpen(image)}>
                <img className="ws-image-tile__image" src={imageUrl(image.id)} alt="" loading="lazy" />
                <strong>{image.name}</strong>
                <span className="ws-secondary">
                  {image.width} × {image.height} · {formatFileSize(image.sizeBytes)}
                </span>
                {!image.alt && <span className="ws-secondary">No description yet</span>}
              </ClickableTile>
            ))}
          </div>
        )}
      </QueryBoundary>
      {open && <ImageModal key={open.id} image={open} canManage={canManage} onClose={() => setOpen(null)} />}
    </div>
  );
}

type ImageValues = {
  name: string;
  alt: TextDraft;
  credit: string;
  creditUrl: string;
  license: string;
  licenseUrl: string;
};

const isWebAddress = (value: string) =>
  value.trim() === '' || /^https:\/\/[^\s/]+/.test(value.trim()) || 'Start with https://';

function ImageModal({ image, canManage, onClose }: { image: WebsiteImage; canManage: boolean; onClose: () => void }) {
  useReturnFocus();
  const queryClient = useQueryClient();
  const [deleting, setDeleting] = useState(false);
  const form = useForm<ImageValues>({
    defaultValues: {
      name: image.name,
      alt: textDraft(image.alt),
      credit: image.credit ?? '',
      creditUrl: image.creditUrl ?? '',
      license: image.license ?? '',
      licenseUrl: image.licenseUrl ?? '',
    },
  });
  const { errors } = form.formState;
  const refresh = () => queryClient.invalidateQueries({ queryKey: websiteKeys.images() });
  const save = useMutation({
    mutationFn: (values: ImageValues) =>
      updateWebsiteImage(image.id, {
        expectedVersion: image.version,
        name: values.name.trim(),
        alt: optionalTextRequest(values.alt),
        credit: optionalLine(values.credit),
        creditUrl: optionalLine(values.creditUrl),
        license: optionalLine(values.license),
        licenseUrl: optionalLine(values.licenseUrl),
      }),
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteWebsiteImage(image.id),
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  if (deleting)
    return (
      <DeleteDialog
        title="Delete image"
        mutation={remove}
        onClose={() => {
          remove.reset();
          setDeleting(false);
        }}
      >
        <p>“{image.name}” is deleted.</p>
      </DeleteDialog>
    );
  return (
    <Modal
      open
      size="lg"
      modalHeading={image.name}
      modalLabel="Image"
      passiveModal={!canManage}
      primaryButtonText={save.isPending ? 'Saving…' : 'Save'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={save.isPending}
      shouldSubmitOnEnter={false}
      onRequestClose={() => {
        if (!save.isPending) onClose();
      }}
      onRequestSubmit={() => void form.handleSubmit((values) => save.mutate(values))()}
    >
      <div className="ws-stack">
        <img className="ws-image-picker__preview" src={imageUrl(image.id)} alt="" />
        <TextInput
          id="image-name"
          labelText="Name"
          helperText="Only shown here"
          maxLength={150}
          readOnly={!canManage}
          invalid={Boolean(errors.name)}
          invalidText="Enter a name"
          {...form.register('name', { validate: (value) => value.trim() !== '' })}
        />
        <TextPair
          control={form.control}
          name="alt"
          id="image-alt"
          label="Description"
          maxLength={500}
          readOnly={!canManage}
          helperText="What the image shows, for people who cannot see it"
        />
        <div className="ws-form-row">
          <TextInput
            id="image-credit"
            labelText="Photographer or source (optional)"
            maxLength={150}
            readOnly={!canManage}
            {...form.register('credit')}
          />
          <TextInput
            id="image-credit-url"
            labelText="Link to the source (optional)"
            maxLength={500}
            readOnly={!canManage}
            invalid={Boolean(errors.creditUrl)}
            invalidText={errors.creditUrl?.message}
            {...form.register('creditUrl', { validate: isWebAddress })}
          />
          <TextInput
            id="image-license"
            labelText="Licence (optional)"
            placeholder="e.g. CC BY-SA 4.0"
            maxLength={100}
            readOnly={!canManage}
            {...form.register('license')}
          />
          <TextInput
            id="image-license-url"
            labelText="Link to the licence (optional)"
            maxLength={500}
            readOnly={!canManage}
            invalid={Boolean(errors.licenseUrl)}
            invalidText={errors.licenseUrl?.message}
            {...form.register('licenseUrl', { validate: isWebAddress })}
          />
        </div>
        <SaveError
          error={save.error}
          onReload={() => {
            void refresh();
            onClose();
          }}
        />
        {canManage && (
          <div>
            <Button kind="danger--tertiary" size="md" renderIcon={TrashCan} onClick={() => setDeleting(true)}>
              Delete image
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

function ColorsTab() {
  const { canPublish } = useWebsiteRights();
  const colors = useQuery(colorsQuery());
  const [editing, setEditing] = useState<WebsiteColor | 'new' | null>(null);
  const [deleting, setDeleting] = useState<WebsiteColor | null>(null);
  const items = colors.data?.items ?? [];
  return (
    <div className="ws-stack">
      <p className="ws-intro">
        A post or notice without a banner image gets one of these colours. A post without a cover shows the default
        image of its colour.
      </p>
      {canPublish && (
        <div>
          <Button renderIcon={Add} onClick={() => setEditing('new')}>
            New colour
          </Button>
        </div>
      )}
      <QueryBoundary query={colors} label="colours">
        <TableContainer>
          <Table aria-label="Colours">
            <TableHead>
              <TableRow>
                <TableHeader>Name</TableHeader>
                <TableHeader>Colour</TableHeader>
                <TableHeader>Default image</TableHeader>
                <TableHeader>Actions</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((color) => (
                <TableRow key={color.id}>
                  <TableCell>{color.name}</TableCell>
                  <TableCell>
                    <span className="ws-inline">
                      <Swatch hex={color.hex} />
                      {color.hex}
                    </span>
                  </TableCell>
                  <TableCell>
                    {color.defaultImageId ? (
                      <img
                        className="ws-thumb"
                        src={imageUrl(color.defaultImageId)}
                        alt={`Default cover for ${color.name}`}
                        loading="lazy"
                      />
                    ) : (
                      'None yet'
                    )}
                  </TableCell>
                  <TableCell>
                    {canPublish && (
                      <RowActions label={`Actions for ${color.name}`}>
                        <IconButton label="Edit" kind="ghost" size="sm" onClick={() => setEditing(color)}>
                          <Edit />
                        </IconButton>
                        {items.length > 1 && (
                          <IconButton label="Delete" kind="ghost" size="sm" onClick={() => setDeleting(color)}>
                            <TrashCan />
                          </IconButton>
                        )}
                      </RowActions>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </QueryBoundary>
      {editing && <ColorModal color={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {deleting && <DeleteColor color={deleting} onClose={() => setDeleting(null)} />}
    </div>
  );
}

function DeleteColor({ color, onClose }: { color: WebsiteColor; onClose: () => void }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => deleteWebsiteColor(color.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: websiteKeys.colors() });
      onClose();
    },
  });
  return (
    <DeleteDialog title="Delete colour" mutation={remove} onClose={onClose}>
      <p>“{color.name}” is no longer offered.</p>
    </DeleteDialog>
  );
}

type ColorValues = { name: string; hex: string; defaultImageId: string | null };

function ColorModal({ color, onClose }: { color?: WebsiteColor; onClose: () => void }) {
  useReturnFocus();
  const queryClient = useQueryClient();
  const form = useForm<ColorValues>({
    defaultValues: { name: color?.name ?? '', hex: color?.hex ?? '', defaultImageId: color?.defaultImageId ?? null },
  });
  const { errors } = form.formState;
  const save = useMutation({
    mutationFn: (values: ColorValues) => {
      const request = {
        name: values.name.trim(),
        hex: values.hex.trim().toLowerCase(),
        defaultImageId: values.defaultImageId,
      };
      return color
        ? updateWebsiteColor(color.id, { expectedVersion: color.version, ...request })
        : createWebsiteColor(request);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: websiteKeys.colors() });
      onClose();
    },
  });
  return (
    <Modal
      open
      size="sm"
      modalHeading={color ? 'Edit colour' : 'New colour'}
      primaryButtonText={save.isPending ? 'Saving…' : color ? 'Save' : 'Create colour'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={save.isPending}
      preventCloseOnClickOutside
      shouldSubmitOnEnter={false}
      onRequestClose={() => {
        if (!save.isPending) onClose();
      }}
      onRequestSubmit={() => void form.handleSubmit((values) => save.mutate(values))()}
    >
      <div className="ws-stack">
        {color && <p className="ws-secondary">Changes also apply to everything that already has this colour.</p>}
        <TextInput
          id="color-name"
          labelText="Name"
          maxLength={60}
          invalid={Boolean(errors.name)}
          invalidText="Enter a name"
          {...form.register('name', { validate: (value) => value.trim() !== '' })}
        />
        <Controller
          control={form.control}
          name="hex"
          rules={{ validate: (value) => /^#[0-9a-f]{6}$/i.test(value.trim()) }}
          render={({ field, fieldState }) => (
            <ColorFieldRow>
              <TextInput
                id="color-hex"
                labelText="Colour"
                placeholder="#be95ff"
                maxLength={7}
                invalid={fieldState.invalid}
                invalidText="Enter a colour such as #be95ff"
                {...field}
              />
              <ColorPicker label="Colour" value={field.value} onChange={field.onChange} />
            </ColorFieldRow>
          )}
        />
        <Controller
          control={form.control}
          name="defaultImageId"
          render={({ field }) => (
            <ImagePicker
              id="color-image"
              label="Default image"
              helperText="The cover of posts in this colour that have none"
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <SaveError
          error={save.error}
          onReload={() => {
            void queryClient.invalidateQueries({ queryKey: websiteKeys.colors() });
            onClose();
          }}
        />
      </div>
    </Modal>
  );
}
