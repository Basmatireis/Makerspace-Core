import {
  Button,
  Checkbox,
  CheckboxGroup,
  ContentSwitcher,
  InlineNotification,
  Select,
  SelectItem,
  Stack,
  Switch,
  TextArea,
  TextInput,
  Tag,
  Tile,
} from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { getGetEventBannerUrl, updateEvent, updateEventFile } from '../../../api/generated/events/events';
import type { Event, EventFile } from '../../../api/generated/models';
import { UnsavedChangesDialog } from '../../../app/UnsavedChangesDialog';
import { useUnsavedChanges } from '../../../app/useUnsavedChanges';
import { SectionHeading } from '../components/Layout';
import { eventMutationMessage } from '../errors';
import { publicLink } from '../format';
import { closedNotice, isClosed, previewPublicEvent } from '../logic';
import { PublicPageView } from '../public/PublicPageView';
import {
  eventFilesQueryOptions,
  eventSessionsQueryOptions,
  eventShiftsQueryOptions,
  invalidateEvents,
} from '../queries';
import { eventBody } from '../requestBodies';

type Values = {
  title: string;
  description: string;
  location: string;
  titleEn: string;
  descriptionEn: string;
  locationEn: string;
};

/** Form on the left, the page as visitors see it on the right. Internal fields are not part of the preview data. */
export function PublicPageTab({
  event,
  now,
  canManage,
  aside,
}: {
  event: Event;
  now: number;
  canManage: boolean;
  /** Shown above the public settings, such as the event's own details. */
  aside?: ReactNode;
}) {
  const client = useQueryClient();
  const [as, setAs] = useState<'visitor' | 'member'>('visitor');
  const sessions = useQuery(eventSessionsQueryOptions(event.id)).data?.items ?? [];
  const shifts = useQuery(eventShiftsQueryOptions(event.id)).data?.items ?? [];
  const files = useQuery(eventFilesQueryOptions(event.id)).data?.items ?? [];
  const form = useForm<Values>({
    defaultValues: {
      title: event.publicTitle ?? '',
      description: event.publicDescription ?? '',
      location: event.publicLocation ?? '',
      titleEn: event.publicTitleEn ?? '',
      descriptionEn: event.publicDescriptionEn ?? '',
      locationEn: event.publicLocationEn ?? '',
    },
  });
  const guard = useUnsavedChanges({ isDirty: form.formState.isDirty });
  const live = event.goLive.publicPage.state === 'live';
  const closed = isClosed(event.status);
  const save = useMutation({
    mutationFn: (value: Values) =>
      updateEvent(
        event.id,
        eventBody(event, {
          publicTitle: value.title.trim() || null,
          publicDescription: value.description.trim() || null,
          publicLocation: value.location.trim() || null,
          publicTitleEn: value.titleEn.trim() || null,
          publicDescriptionEn: value.descriptionEn.trim() || null,
          publicLocationEn: value.locationEn.trim() || null,
        }),
      ),
    onSuccess: async (_, value) => {
      await invalidateEvents(client);
      form.reset(value);
    },
  });
  const fileChange = useMutation({
    mutationFn: ({
      file,
      visibility,
      isBanner,
    }: {
      file: EventFile;
      visibility: EventFile['visibility'];
      isBanner: boolean;
    }) =>
      updateEventFile(event.id, file.id, {
        description: file.description ?? null,
        visibility,
        isBanner,
        expectedVersion: file.version,
      }),
    onSuccess: () => invalidateEvents(client),
  });
  const values = form.watch();
  const images = files.filter((file) => file.contentType.startsWith('image/'));
  const banner = files.find((file) => file.isBanner);
  const bannerDisabled = !canManage || images.length === 0 || fileChange.isPending;
  const documents = files.filter((file) => !file.isBanner);
  const editable = canManage && !closed;
  const preview = previewPublicEvent(
    { ...event, publicTitle: values.title, publicDescription: values.description, publicLocation: values.location },
    sessions,
    shifts,
    files,
    now,
  );
  const titleMissing = live && values.title.trim() === '';
  const needsGerman = (german: 'title' | 'description' | 'location') => (english: string, all: Values) =>
    english.trim() === '' || all[german].trim() !== '' || 'Enter the German text too';
  const englishError = (name: 'titleEn' | 'descriptionEn' | 'locationEn') => ({
    invalid: Boolean(form.formState.errors[name]),
    invalidText: form.formState.errors[name]?.message,
  });
  const submit = form.handleSubmit((value) => {
    if (!save.isPending) save.mutate(value);
  });

  return (
    <div className="evl-public-tab">
      <figure className="evl-preview" aria-label="Preview of the public page">
        <div className="evl-preview__bar">
          <span className="evl-preview__dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="evl-preview__url">{publicLink(event.publicId)}</span>
          <Tag size="sm" type={live ? 'green' : 'gray'}>
            {live ? 'Live' : 'Not live'}
          </Tag>
          <ContentSwitcher
            size="sm"
            selectedIndex={as === 'visitor' ? 0 : 1}
            onChange={({ name }) => setAs(name as 'visitor' | 'member')}
          >
            <Switch name="visitor" text="Visitor" />
            <Switch name="member" text="Member" />
          </ContentSwitcher>
        </div>
        {/* The preview is a picture of the page: no focus, no clicks inside it. */}
        <div className="evl-preview__page" inert>
          <PublicPageView
            event={preview}
            mode="preview"
            signedIn={as === 'member'}
            bannerUrl={`${getGetEventBannerUrl(event.id)}?v=${encodeURIComponent(banner?.updatedAt ?? '')}`}
          />
        </div>
      </figure>
      <div className="evl-public-tab__side">
        {aside}
        <Tile>
          <form onSubmit={(event) => void submit(event)}>
            <Stack gap={5}>
              <SectionHeading title="Public texts" />
              <p className="section-description">
                The website shows the German text to visitors who read English while the English one is empty.
              </p>
              {!editable && (
                <InlineNotification
                  kind="info"
                  lowContrast
                  hideCloseButton
                  title="Read-only"
                  subtitle={closed ? closedNotice(event.status) : 'You can preview the page but not change it.'}
                />
              )}
              {save.isError && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  hideCloseButton
                  title="Texts not saved"
                  subtitle={eventMutationMessage(save.error)}
                />
              )}
              <TextInput
                id="ev-pub-title"
                labelText="Public title (German)"
                helperText="Shown instead of the internal name."
                disabled={!editable}
                invalid={titleMissing}
                invalidText="Required while the public page is live"
                maxLength={200}
                {...form.register('title')}
              />
              <TextInput
                id="ev-pub-title-en"
                labelText="Public title (English, optional)"
                lang="en"
                disabled={!editable}
                {...englishError('titleEn')}
                maxLength={200}
                {...form.register('titleEn', { validate: needsGerman('title') })}
              />
              <TextArea
                id="ev-pub-description"
                labelText="Public description (German)"
                rows={5}
                disabled={!editable}
                maxLength={10000}
                {...form.register('description')}
              />
              <TextArea
                id="ev-pub-description-en"
                labelText="Public description (English, optional)"
                lang="en"
                rows={5}
                disabled={!editable}
                {...englishError('descriptionEn')}
                maxLength={10000}
                {...form.register('descriptionEn', { validate: needsGerman('description') })}
              />
              <TextInput
                id="ev-pub-location"
                labelText="Public location (German)"
                disabled={!editable}
                maxLength={500}
                {...form.register('location')}
              />
              <TextInput
                id="ev-pub-location-en"
                labelText="Public location (English, optional)"
                lang="en"
                disabled={!editable}
                {...englishError('locationEn')}
                maxLength={500}
                {...form.register('locationEn', { validate: needsGerman('location') })}
              />
              {editable && (
                <div className="ev-inline">
                  <Button type="submit" disabled={!form.formState.isDirty || save.isPending || titleMissing}>
                    {save.isPending ? 'Saving…' : 'Save texts'}
                  </Button>
                  <Button kind="ghost" disabled={!form.formState.isDirty} onClick={() => form.reset()}>
                    Discard
                  </Button>
                  {form.formState.isDirty && <span className="ev-secondary">Unsaved changes</span>}
                </div>
              )}
            </Stack>
          </form>
        </Tile>
        <Tile>
          <Stack gap={5}>
            <SectionHeading title="Banner and files" />
            {fileChange.isError && (
              <InlineNotification
                kind="error"
                lowContrast
                hideCloseButton
                title="File not updated"
                subtitle={eventMutationMessage(fileChange.error)}
              />
            )}
            {/* A disabled field greys its helper text below the contrast minimum, so the reason it is off is a
                separate, readable line. */}
            <Select
              id="ev-pub-banner"
              labelText="Banner image"
              helperText={bannerDisabled ? undefined : 'Shown on the public page.'}
              disabled={bannerDisabled}
              value={banner?.id ?? ''}
              onChange={(e) => {
                const chosen = images.find((file) => file.id === e.target.value);
                if (chosen) fileChange.mutate({ file: chosen, visibility: 'public', isBanner: true });
                else if (banner) fileChange.mutate({ file: banner, visibility: banner.visibility, isBanner: false });
              }}
            >
              <SelectItem value="" text="No banner" />
              {images.map((file) => (
                <SelectItem key={file.id} value={file.id} text={file.originalFilename} />
              ))}
            </Select>
            {images.length === 0 && <p className="section-description">Upload an image under Files first.</p>}
            {documents.length > 0 && (
              <CheckboxGroup legendText="Files visitors can download">
                {documents.map((file) => (
                  <Checkbox
                    key={file.id}
                    id={`ev-pub-file-${file.id}`}
                    labelText={file.originalFilename}
                    checked={file.visibility === 'public'}
                    disabled={!canManage || fileChange.isPending}
                    onChange={(_, { checked }) =>
                      fileChange.mutate({ file, visibility: checked ? 'public' : 'internal', isBanner: false })
                    }
                  />
                ))}
              </CheckboxGroup>
            )}
          </Stack>
        </Tile>
      </div>
      <UnsavedChangesDialog guard={guard} />
    </div>
  );
}
