import type { ReactNode } from 'react';
import { Checkbox, InlineNotification, Modal, TextArea, TextInput, TimePicker } from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { createEventSession, updateEventSession } from '../../../api/generated/events/events';
import type { Event, EventSession } from '../../../api/generated/models';
import { DateInput } from '../../../app/DateInput';
import { dateInAppTimeZone, timeInAppTimeZone } from '../../../app/dateTime';
import { UnsavedChangesDialog } from '../../../app/UnsavedChangesDialog';
import { useLatestCallback } from '../../../app/useLatestCallback';
import { useUnsavedChanges } from '../../../app/useUnsavedChanges';
import { FieldRow, FormSection, FormSections, OvernightHint } from '../components/FormSection';
import { eventMutationMessage } from '../errors';
import { endDayOf, overnightHint, toInstant } from '../format';
import { invalidateEvents } from '../queries';
import { sessionBody } from '../requestBodies';

type Values = {
  name: string;
  location: string;
  description: string;
  nameEn: string;
  locationEn: string;
  descriptionEn: string;
  date: string;
  start: string;
  endDate: string;
  end: string;
  isPublic: boolean;
};

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Adds or edits a programme session: what visitors attend. */
export function SessionDialog({
  event,
  session,
  lastDate,
  onClose,
  switcher,
}: {
  event: Event;
  session?: EventSession;
  /** The day of the latest session, so the next one starts on the same day. */
  lastDate?: string;
  onClose: () => void;
  /** The Programme item / Shift switch of "Add to schedule"; adding only. */
  switcher?: ReactNode;
}) {
  const client = useQueryClient();
  const initialDate = session
    ? dateInAppTimeZone(session.startsAt)
    : (lastDate ?? dateInAppTimeZone(new Date(Date.now() + 7 * 86_400_000)));
  const form = useForm<Values>({
    defaultValues: {
      name: session?.name ?? '',
      location: session ? (session.location ?? '') : (event.location ?? ''),
      description: session?.description ?? '',
      nameEn: session?.nameEn ?? '',
      locationEn: session?.locationEn ?? '',
      descriptionEn: session?.descriptionEn ?? '',
      date: initialDate,
      start: session ? timeInAppTimeZone(session.startsAt) : '10:00',
      endDate: session ? dateInAppTimeZone(session.endsAt) : initialDate,
      end: session ? timeInAppTimeZone(session.endsAt) : '14:00',
      isPublic: session?.isPublic ?? true,
    },
  });
  const guard = useUnsavedChanges({ isDirty: form.formState.isDirty });
  const save = useMutation({
    mutationFn: (value: Values) => {
      const input = {
        name: value.name.trim() || null,
        location: value.location.trim() || null,
        description: value.description.trim() || null,
        nameEn: value.nameEn.trim() || null,
        locationEn: value.locationEn.trim() || null,
        descriptionEn: value.descriptionEn.trim() || null,
        startsAt: toInstant(value.date, value.start),
        endsAt: toInstant(endDayOf(value.date, value.start, value.end, value.endDate), value.end),
        isPublic: value.isPublic,
      };
      return session
        ? updateEventSession(event.id, session.id, sessionBody(session, input))
        : createEventSession(event.id, { ...input, status: 'scheduled' });
    },
    onSuccess: async () => {
      await invalidateEvents(client);
      guard.bypassAfterSubmit(onClose);
    },
  });
  const requestClose = useLatestCallback(() => {
    if (!save.isPending) guard.requestDiscard(onClose);
  });
  const submit = form.handleSubmit((value) => {
    if (!save.isPending) save.mutate(value);
  });
  const isPublic = form.watch('isPublic');
  const needsGerman = (german: 'name' | 'location' | 'description') => (english: string, all: Values) =>
    english.trim() === '' || all[german].trim() !== '' || 'Enter the German text too';
  const englishError = (name: 'nameEn' | 'locationEn' | 'descriptionEn') => ({
    invalid: Boolean(form.formState.errors[name]),
    invalidText: form.formState.errors[name]?.message,
  });
  const date = form.watch('date');
  const endDate = form.watch('endDate');
  return (
    <>
      <Modal
        open={!guard.dialogOpen}
        size={switcher ? 'lg' : 'md'}
        modalHeading={session ? 'Edit programme item' : switcher ? 'Add to schedule' : 'Add programme item'}
        modalLabel={event.name}
        primaryButtonText={save.isPending ? 'Saving…' : session ? 'Save' : 'Add programme item'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={save.isPending}
        preventCloseOnClickOutside
        onRequestClose={requestClose}
        onRequestSubmit={() => void submit()}
      >
        <FormSections>
          {switcher}
          {save.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Session not saved"
              subtitle={eventMutationMessage(save.error)}
            />
          )}
          <FormSection title="Basics">
            <TextInput
              id="ev-session-name"
              labelText="Name (optional)"
              helperText="Shown on the public page."
              maxLength={200}
              {...form.register('name')}
            />
            <TextInput id="ev-session-location" labelText="Location" maxLength={500} {...form.register('location')} />
            <TextArea
              id="ev-session-description"
              labelText="Description (optional)"
              rows={3}
              maxLength={10000}
              {...form.register('description')}
            />
          </FormSection>
          <FormSection title="English for the website (optional)">
            <TextInput
              id="ev-session-name-en"
              labelText="Name in English"
              helperText="The website shows the German text while the English one is empty."
              lang="en"
              maxLength={200}
              {...englishError('nameEn')}
              {...form.register('nameEn', { validate: needsGerman('name') })}
            />
            <TextInput
              id="ev-session-location-en"
              labelText="Location in English"
              lang="en"
              maxLength={500}
              {...englishError('locationEn')}
              {...form.register('locationEn', { validate: needsGerman('location') })}
            />
            <TextArea
              id="ev-session-description-en"
              labelText="Description in English"
              lang="en"
              rows={3}
              maxLength={10000}
              {...englishError('descriptionEn')}
              {...form.register('descriptionEn', { validate: needsGerman('description') })}
            />
          </FormSection>
          <FormSection title="When">
            <FieldRow>
              <Controller
                name="date"
                control={form.control}
                rules={{ required: true }}
                render={({ field, fieldState }) => (
                  <DateInput
                    id="ev-session-date"
                    labelText="Start day"
                    value={field.value}
                    onChange={(next) => {
                      // The end day follows the start day until someone sets a different one.
                      if (form.getValues('endDate') === field.value)
                        form.setValue('endDate', next, { shouldDirty: true });
                      field.onChange(next);
                    }}
                    invalid={Boolean(fieldState.error)}
                    invalidText="Choose a day."
                  />
                )}
              />
              <TimePicker
                id="ev-session-start"
                labelText="Start time (24-hour)"
                placeholder="HH:MM"
                pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
                invalid={Boolean(form.formState.errors.start)}
                invalidText="Use HH:MM."
                {...form.register('start', { required: true, pattern: CLOCK })}
              />
            </FieldRow>
            <FieldRow>
              <Controller
                name="endDate"
                control={form.control}
                render={({ field }) => (
                  <DateInput
                    id="ev-session-end-date"
                    labelText="End day"
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
              <TimePicker
                id="ev-session-end"
                labelText="End time (24-hour)"
                placeholder="HH:MM"
                pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
                invalid={Boolean(form.formState.errors.end)}
                invalidText="The end must be after the start."
                {...form.register('end', {
                  required: true,
                  pattern: CLOCK,
                  validate: (value, values) =>
                    `${endDayOf(values.date, values.start, value, values.endDate)}T${value}` >
                    `${values.date}T${values.start}`,
                })}
              />
            </FieldRow>
            <OvernightHint text={overnightHint(date, form.watch('start'), form.watch('end'), endDate)} />
          </FormSection>
          <FormSection title="Visibility">
            <Controller
              name="isPublic"
              control={form.control}
              render={({ field }) => (
                <Checkbox
                  id="ev-session-public"
                  labelText="Show on the public page"
                  helperText={
                    isPublic
                      ? 'Public: visitors see this session in the programme.'
                      : 'Internal: only the team sees this session.'
                  }
                  checked={field.value}
                  onChange={(_, { checked }) => field.onChange(checked)}
                />
              )}
            />
          </FormSection>
        </FormSections>
      </Modal>
      <UnsavedChangesDialog guard={guard} />
    </>
  );
}
