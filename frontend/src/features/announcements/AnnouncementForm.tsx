import { useEffect, useId, useMemo, useState } from 'react';
import {
  Button,
  Checkbox,
  ContentSwitcher,
  InlineNotification,
  MultiSelect,
  Select,
  SelectItem,
  Switch,
  TextArea,
  TextInput,
} from '@carbon/react';
import { Link as LinkIcon } from '@carbon/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import {
  createAnnouncement,
  deleteAnnouncement,
  stopAnnouncement,
  updateAnnouncement,
} from '../../api/generated/announcements/announcements';
import type { Announcement, AnnouncementChoice, AnnouncementList } from '../../api/generated/models';
import { DetailPanel } from '../../app/components/DetailPanel';
import { instantToZonedDateTimeValue } from '../../app/dateTime';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { useLatestCallback } from '../../app/useLatestCallback';
import { errorMessage, isStaleWrite } from '../website/model';
import { LookFields } from './LookFields';
import {
  APP_AS,
  canPostpone,
  draftOf,
  inApp,
  KIOSK_AS,
  newDraft,
  problemsOf,
  requestOf,
  say,
  SCREENS_AS,
  type Draft,
  type Lang,
  type Place,
  type Status,
} from './model';
import { Places } from './Places';

const MAX_TITLE = 120;
const MAX_TEXT = 2000;

/**
 * The open row is the form: nothing to switch on first. Changes go live with Save, because half a sentence must not
 * reach the screens. Without `entry` it writes a new announcement.
 */
export function AnnouncementForm({
  entry,
  status,
  list,
  now,
  onDirty,
  onCancel,
  onSaved,
  onDeleted,
  onReload,
}: {
  entry?: Announcement;
  status?: Status;
  list: Pick<AnnouncementList, 'places' | 'displays' | 'roles'>;
  now: number;
  onDirty: (dirty: boolean) => void;
  onCancel?: () => void;
  onSaved: (item: Announcement) => void;
  onDeleted?: () => void;
  /** Loads the current version after somebody else changed it; drops the edits. */
  onReload: () => void;
}) {
  const id = useId();
  const [lang, setLang] = useState<Lang>('de');
  const [tried, setTried] = useState(false);
  const [linking, setLinking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Set by a save that failed in the options of a place, which then come to the front once.
  const [front, setFront] = useState<{ place: Place }>();
  const { places: allowed } = list;
  // A saved or reloaded announcement brings new values; the parent keeps the entry while there are edits.
  const values = useMemo(() => (entry ? draftOf(entry) : newDraft(allowed)), [entry, allowed]);
  const form = useForm<Draft>({ values });
  const draft = { ...values, ...useWatch({ control: form.control }) } as Draft;
  const { isDirty } = form.formState;
  const reportDirty = useLatestCallback(onDirty);
  useEffect(() => reportDirty(isDirty), [isDirty, reportDirty]);

  const put = <Key extends keyof Draft>(key: Key, value: Draft[Key]) =>
    form.setValue(key, value as never, { shouldDirty: true });
  const problems = problemsOf(draft);
  const shown = tried ? problems : {};

  const save = useMutation({
    mutationFn: (request: ReturnType<typeof requestOf>) =>
      entry
        ? updateAnnouncement(entry.id, { ...request, expectedVersion: entry.version })
        : createAnnouncement(request),
    onSuccess: (item) => {
      setTried(false);
      // Also when the request was the same after trimming: the form must not stay changed.
      form.reset(draftOf(item));
      onSaved(item);
    },
  });
  const stop = useMutation({
    mutationFn: (item: Announcement) => stopAnnouncement(item.id, { expectedVersion: item.version }),
    onSuccess: onSaved,
  });
  const remove = useMutation({
    mutationFn: (item: Announcement) => deleteAnnouncement(item.id, { expectedVersion: item.version }),
    onSuccess: () => {
      setDeleting(false);
      onDeleted?.();
    },
    onError: (cause) => {
      if (isStaleWrite(cause)) onReload();
    },
  });
  const pending = save.isPending || stop.isPending;
  const error = save.error ?? stop.error;

  const submit = () => {
    setTried(true);
    if (Object.keys(problems).length > 0) {
      if (problems.title || problems.text || problems.linkLabel) setLang('de');
      if (problems.screens || problems.roles) setFront({ place: problems.screens ? 'screens' : 'app' });
      return;
    }
    save.mutate(requestOf(draft, entry));
  };
  const discard = () => {
    form.reset(values);
    setTried(false);
    setLinking(false);
    save.reset();
  };

  const planned = draft.from > instantToZonedDateTimeValue(new Date(now));
  const german = (key: 'title' | 'text' | 'linkLabel') => (lang === 'en' ? draft[key].de : undefined);
  const write = (key: 'title' | 'text' | 'linkLabel') => (event: { target: { value: string } }) =>
    put(key, { ...draft[key], [lang]: event.target.value });

  const options = (place: Place) => {
    if (place === 'screens')
      return (
        <>
          <ShowAs
            id={`${id}-screens-as`}
            options={SCREENS_AS}
            value={draft.screensStyle}
            onChange={(value) => put('screensStyle', value)}
          />
          <Choices
            id={`${id}-displays`}
            title="Which screens"
            empty={draft.displaysGone ? 'None' : 'All screens'}
            noun="screens"
            items={list.displays}
            chosen={draft.displayIds}
            problem={shown.screens}
            onChange={(value) => {
              put('displayIds', value);
              put('displaysGone', false);
            }}
          />
        </>
      );
    if (place === 'kiosk')
      return (
        <>
          <ShowAs
            id={`${id}-kiosk-as`}
            options={KIOSK_AS}
            value={draft.kioskStyle}
            onChange={(value) => put('kioskStyle', value)}
          />
          {draft.kioskStyle === 'checkin' && (
            <Checkbox
              id={`${id}-must-tap`}
              labelText="Must be tapped away"
              checked={draft.mustTap}
              onChange={(_, { checked }) => put('mustTap', checked)}
            />
          )}
        </>
      );
    if (place === 'app')
      return (
        <>
          <ShowAs
            id={`${id}-app-as`}
            options={APP_AS}
            value={draft.appStyle}
            onChange={(value) => put('appStyle', value)}
          />
          <Choices
            id={`${id}-roles`}
            title="Who sees it"
            empty="Choose roles"
            noun="roles"
            items={list.roles}
            chosen={draft.roleIds}
            problem={shown.roles}
            onChange={(value) => put('roleIds', value)}
          />
          {canPostpone(draft.appStyle) && (
            <Checkbox
              id={`${id}-later`}
              labelText="Offer “Remind me later”"
              checked={draft.allowLater}
              onChange={(_, { checked }) => put('allowLater', checked)}
            />
          )}
          {list.roles.length === 0 && (
            <p className="an-quiet">Choosing roles also needs the permission to read roles.</p>
          )}
          {entry?.reach && (
            <p className="an-quiet">
              Read by {entry.reach.read} of {entry.reach.recipients}
            </p>
          )}
        </>
      );
    return null;
  };

  return (
    <DetailPanel className="an-form">
      <fieldset className="an-columns" disabled={pending} aria-label="Announcement">
        <div className="an-fields">
          <div className="an-title">
            <TextInput
              id={`${id}-title`}
              labelText="Title"
              lang={lang}
              maxLength={MAX_TITLE}
              placeholder={german('title')}
              value={draft.title[lang]}
              onChange={write('title')}
              invalid={lang === 'de' && Boolean(shown.title)}
              invalidText={shown.title}
            />
            <ContentSwitcher
              size="md"
              aria-label="Language"
              selectedIndex={lang === 'de' ? 0 : 1}
              onChange={({ name }) => setLang(name as Lang)}
            >
              <Switch name="de" text="DE" />
              <Switch name="en" text="EN" />
            </ContentSwitcher>
          </div>
          <TextArea
            id={`${id}-text`}
            labelText="Text"
            rows={2}
            lang={lang}
            maxLength={MAX_TEXT}
            placeholder={german('text')}
            value={draft.text[lang]}
            onChange={write('text')}
            invalid={lang === 'de' && Boolean(shown.text)}
            invalidText={shown.text}
          />
          <div className="an-times">
            <TextInput
              id={`${id}-from`}
              type="datetime-local"
              labelText="From"
              helperText={entry || draft.from ? undefined : 'Empty: now'}
              value={draft.from}
              onChange={(event) => put('from', event.target.value)}
              invalid={Boolean(shown.from)}
              invalidText={shown.from}
            />
            <TextInput
              id={`${id}-until`}
              type="datetime-local"
              labelText="Until"
              helperText={draft.until ? undefined : 'Empty: until you stop it'}
              value={draft.until}
              onChange={(event) => put('until', event.target.value)}
              invalid={Boolean(shown.until)}
              invalidText={shown.until}
            />
          </div>
          <LookFields
            look={draft}
            problem={problems.color}
            onChange={(change) => {
              for (const [key, value] of Object.entries(change)) put(key as keyof Draft, value as never);
            }}
          />
          {linking || draft.linkUrl ? (
            <div className="an-times">
              <TextInput
                id={`${id}-link`}
                labelText="Link"
                placeholder="https://…"
                maxLength={500}
                value={draft.linkUrl}
                onChange={(event) => put('linkUrl', event.target.value)}
                invalid={Boolean(shown.link)}
                invalidText={shown.link}
              />
              {draft.places.includes('website') && (
                <TextInput
                  id={`${id}-link-label`}
                  labelText="Button on the website"
                  lang={lang}
                  maxLength={100}
                  placeholder={german('linkLabel') || (lang === 'de' ? 'Mehr erfahren' : 'Find out more')}
                  value={draft.linkLabel[lang]}
                  onChange={write('linkLabel')}
                  invalid={lang === 'de' && Boolean(shown.linkLabel)}
                  invalidText={shown.linkLabel}
                />
              )}
            </div>
          ) : (
            <Button className="an-link" kind="ghost" size="sm" renderIcon={LinkIcon} onClick={() => setLinking(true)}>
              Add link
            </Button>
          )}
        </div>
        <div>
          <Places
            id={id}
            places={allowed}
            chosen={draft.places}
            title={say(draft.title, lang) || 'Titel'}
            text={say(draft.text, lang)}
            look={draft}
            options={options}
            front={front}
            onToggle={(place, on) =>
              put(
                'places',
                allowed.filter((other) => (other === place ? on : draft.places.includes(other))),
              )
            }
          />
          {shown.places && (
            <p className="an-error" role="alert">
              {shown.places}
            </p>
          )}
        </div>
      </fieldset>
      {Boolean(error) && (
        <div className="an-failed">
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Not saved"
            subtitle={
              isStaleWrite(error)
                ? 'Somebody else changed this in the meantime. Load the current version first.'
                : errorMessage(error)
            }
          />
          {isStaleWrite(error) && (
            <Button
              kind="tertiary"
              size="sm"
              onClick={() => {
                discard();
                stop.reset();
                onReload();
              }}
            >
              Load current version
            </Button>
          )}
        </div>
      )}
      <div className="an-actions">
        {entry && !isDirty && status === 'live' && (
          <Button kind="danger--ghost" size="md" disabled={pending} onClick={() => stop.mutate(entry)}>
            Stop now
          </Button>
        )}
        {entry && !isDirty && status !== 'live' && (
          <Button kind="danger--ghost" size="md" disabled={pending} onClick={() => setDeleting(true)}>
            Delete
          </Button>
        )}
        {(!entry || isDirty) && (
          <div className="an-save">
            <Button kind="secondary" disabled={pending} onClick={entry ? discard : onCancel}>
              {entry ? 'Discard' : 'Cancel'}
            </Button>
            <Button disabled={pending} onClick={submit}>
              {save.isPending ? 'Saving…' : entry ? 'Save' : planned ? 'Plan' : 'Show now'}
            </Button>
          </div>
        )}
      </div>
      <DestructiveActionDialog
        open={deleting}
        title="Delete announcement?"
        fate="permanent"
        confirmLabel="Delete"
        pending={remove.isPending}
        error={remove.isError ? errorMessage(remove.error) : undefined}
        onConfirm={() => entry && remove.mutate(entry)}
        onClose={() => {
          setDeleting(false);
          remove.reset();
        }}
      >
        <p>“{inApp(entry?.title)}” disappears from this list.</p>
      </DestructiveActionDialog>
    </DetailPanel>
  );
}

function ShowAs<Style extends string>({
  id,
  options,
  value,
  onChange,
}: {
  id: string;
  options: readonly (readonly [Style, string])[];
  value: Style;
  onChange: (value: Style) => void;
}) {
  return (
    <Select
      id={id}
      size="md"
      labelText="Shows as"
      value={value}
      onChange={(event) => onChange(event.target.value as Style)}
    >
      {options.map(([key, label]) => (
        <SelectItem key={key} value={key} text={label} />
      ))}
    </Select>
  );
}

function Choices({
  id,
  title,
  empty,
  noun,
  items,
  chosen,
  problem,
  onChange,
}: {
  id: string;
  title: string;
  empty: string;
  noun: string;
  items: AnnouncementChoice[];
  chosen: string[];
  problem?: string;
  onChange: (ids: string[]) => void;
}) {
  const selected = items.filter((item) => chosen.includes(item.id));
  // Choices the user may not read keep their place in the count.
  const label =
    chosen.length === 0
      ? empty
      : selected.length === chosen.length
        ? selected.map(({ name }) => name).join(', ')
        : `${chosen.length} ${noun}`;
  return (
    <MultiSelect<AnnouncementChoice>
      id={id}
      size="md"
      titleText={title}
      label={label}
      items={items}
      itemToString={(item) => item?.name ?? ''}
      selectedItems={selected}
      invalid={Boolean(problem)}
      invalidText={problem}
      onChange={({ selectedItems }) => onChange((selectedItems ?? []).map((item) => item.id))}
    />
  );
}
