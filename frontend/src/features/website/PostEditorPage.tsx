import './styles.scss';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  Button,
  ContentSwitcher,
  InlineNotification,
  Modal,
  RadioButton,
  RadioButtonGroup,
  Stack,
  Switch,
} from '@carbon/react';
import { Link as LinkIcon, ListBulleted, TextBold, TextScale } from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm, useWatch, type Control } from 'react-hook-form';
import ReactMarkdown from 'react-markdown';
import { useNavigate, useParams } from 'react-router-dom';
import type { WebsiteColor, WebsiteImage, WebsitePost, WebsitePostPattern } from '../../api/generated/models';
import {
  createWebsitePost,
  setWebsitePostPublication,
  updateWebsiteImage,
  updateWebsitePost,
} from '../../api/generated/website/website';
import { DateTimeInput } from '../../app/DateInput';
import {
  APP_TIME_ZONE,
  formatDateTime,
  instantToZonedDateTimeValue,
  isZonedDateTimeValue,
  zonedDateTimeValueToISO,
} from '../../app/dateTime';
import { PageShell } from '../../app/PageShell';
import { InlineLoadingState } from '../../app/PageState';
import { useNotify } from '../../app/toasts';
import { UnsavedChangesDialog } from '../../app/UnsavedChangesDialog';
import { useUnsavedChanges } from '../../app/useUnsavedChanges';
import { textOn } from '../events/edit/artwork';
import { discardImages, imageUrl } from './imageUpload';
import {
  errorMessage,
  optionalLine,
  optionalTextRequest,
  postStatus,
  textDraft,
  textRequest,
  useReturnFocus,
  useWebsiteRights,
  type TextDraft,
} from './model';
import { DeletePostDialog } from './DeletePostDialog';
import { Panel, PublishRightNote, QueryBoundary, SaveError } from './parts';
import { ButtonPanel, ColorSwatches, CoverField, PictureField } from './PostPanels';
import { PatternField } from './PatternField';
import { PatternView } from './PatternView';
import { websitePaths } from './paths';
import { colorsQuery, imagesQuery, postQuery, websiteKeys } from './queries';

export type Lang = 'de' | 'en';
export type CoverMode = 'same' | 'pattern' | 'image';
export type PostValues = {
  title: TextDraft;
  summary: TextDraft;
  body: TextDraft;
  linkLabel: TextDraft;
  linkUrl: string;
  colorId: string;
  imageId: string | null;
  imageAlt: TextDraft;
  imageCredit: string;
  /** What the overview shows: the picture of the post, its pattern, or the picture `coverId`. */
  coverMode: CoverMode;
  coverId: string | null;
  pattern: WebsitePostPattern | null;
};

const coverModeOf = (post?: WebsitePost): CoverMode =>
  !post || post.coverImageId === post.bannerImageId ? 'same' : post.coverImageId ? 'image' : 'pattern';

function valuesOf(
  post: WebsitePost | undefined,
  colors: readonly WebsiteColor[],
  images: readonly WebsiteImage[],
): PostValues {
  const image = images.find((item) => item.id === post?.bannerImageId);
  return {
    title: textDraft(post?.title),
    summary: textDraft(post?.summary),
    body: textDraft(post?.body),
    linkLabel: textDraft(post?.linkLabel),
    linkUrl: post?.linkUrl ?? '',
    // A new post starts with any colour, so that they do not all look the same.
    colorId: post?.colorId ?? colors[Math.floor(Math.random() * colors.length)]?.id ?? '',
    imageId: post?.bannerImageId ?? null,
    imageAlt: textDraft(image?.alt),
    imageCredit: image?.credit ?? '',
    coverMode: coverModeOf(post),
    coverId: coverModeOf(post) === 'image' ? (post?.coverImageId ?? null) : null,
    pattern: post?.pattern ?? null,
  };
}

const coverIdOf = ({ coverMode, coverId, imageId }: PostValues) =>
  ({ same: imageId, pattern: null, image: coverId })[coverMode];

const requestOf = (values: PostValues) => ({
  title: textRequest(values.title),
  summary: textRequest(values.summary),
  body: textRequest(values.body),
  linkLabel: optionalTextRequest(values.linkLabel),
  linkUrl: optionalLine(values.linkUrl),
  colorId: values.colorId,
  bannerImageId: values.imageId,
  coverImageId: coverIdOf(values),
  pattern: values.pattern,
});

/** `/website/posts/new` and `/website/posts/:postId`. */
export function PostEditorPage() {
  const { postId } = useParams();
  // The form starts from fresh data, not from what an earlier visit left in the cache.
  const post = useQuery({ ...postQuery(postId ?? ''), enabled: postId !== undefined, refetchOnMount: 'always' });
  const colors = useQuery(colorsQuery());
  const images = useQuery(imagesQuery());
  // Loading the current version after a conflict starts the editor again.
  const [round, setRound] = useState(0);
  const page = (
    <QueryBoundary query={colors} label="colours">
      <QueryBoundary query={images} label="pictures">
        <PostEditor
          key={`${postId ?? 'new'}-${round}`}
          loaded={post.data}
          colors={colors.data?.items ?? []}
          images={images.data?.items ?? []}
          onReload={() =>
            void Promise.all([post.refetch(), images.refetch()]).then(() => setRound((current) => current + 1))
          }
        />
      </QueryBoundary>
    </QueryBoundary>
  );
  if (postId === undefined || (post.data && post.isFetchedAfterMount)) return page;
  return (
    <PageShell title="Post" breadcrumbs={[{ label: 'Website', to: websitePaths.posts }]}>
      <QueryBoundary query={post} label="post">
        <InlineLoadingState label="Loading post" />
      </QueryBoundary>
    </PageShell>
  );
}

function PostEditor({
  loaded,
  colors,
  images,
  onReload,
}: {
  loaded?: WebsitePost;
  colors: readonly WebsiteColor[];
  images: readonly WebsiteImage[];
  onReload: () => void;
}) {
  const navigate = useNavigate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const { canManage, canPublish } = useWebsiteRights();
  // The version these edits started from; a refetch in the background must not replace it.
  const [post, setPost] = useState(loaded);
  const [lang, setLang] = useState<Lang>('de');
  const [writing, setWriting] = useState(false);
  const [dialog, setDialog] = useState<'publish' | 'delete' | null>(null);
  // Pictures uploaded here and not used in the end are deleted again.
  const uploaded = useRef<string[]>([]);
  const [initial] = useState(() => valuesOf(post, colors, images));
  const form = useForm<PostValues>({ defaultValues: initial });
  const { control } = form;
  const { isDirty } = form.formState;
  const watched = useWatch({ control }) as PostValues;
  const online = Boolean(post?.publishedAt);
  const readOnly = online ? !canPublish : !canManage;
  const guard = useUnsavedChanges({ isDirty });

  const stored = async (saved: WebsitePost) => {
    setPost(saved);
    queryClient.setQueryData(websiteKeys.post(saved.id), saved);
    await queryClient.invalidateQueries({ queryKey: websiteKeys.posts() });
  };
  /** Stores what is on screen; a post without changes stays as it is. */
  const store = async (values: PostValues) => {
    if (post && !form.formState.isDirty) return post;
    const image = queryClient
      .getQueryData(imagesQuery().queryKey)
      ?.items.find((item: WebsiteImage) => item.id === values.imageId);
    const alt = optionalTextRequest(values.imageAlt);
    const credit = optionalLine(values.imageCredit);
    if (image && (alt?.de !== image.alt?.de || alt?.en !== image.alt?.en || credit !== image.credit)) {
      const { name, creditUrl, license, licenseUrl, version } = image;
      await updateWebsiteImage(image.id, {
        ...{ name, creditUrl, license, licenseUrl, alt, credit },
        expectedVersion: version,
      });
      await queryClient.invalidateQueries({ queryKey: websiteKeys.images() });
    }
    const request = requestOf(values);
    const saved = post
      ? await updateWebsitePost(post.id, { expectedVersion: post.version, ...request })
      : await createWebsitePost(request);
    const unused = [post?.bannerImageId, post?.coverImageId, ...uploaded.current].filter(
      (id): id is string => Boolean(id) && id !== saved.bannerImageId && id !== saved.coverImageId,
    );
    uploaded.current = [];
    await stored(saved);
    form.reset(values);
    if (unused.length) void discardImages(unused).then(() => queryClient.invalidateQueries(imagesQuery()));
    return saved;
  };
  /** A new post has its own address once it exists. */
  const settle = (saved: WebsitePost) => {
    if (!loaded) guard.bypassAfterSubmit(() => void navigate(websitePaths.post(saved.id), { replace: true }));
  };
  const save = useMutation({
    mutationFn: store,
    onSuccess: (saved) => {
      notify({ kind: 'success', title: online ? 'Post saved' : 'Draft saved' });
      settle(saved);
    },
  });
  const publication = useMutation({
    mutationFn: async (publishedAt: string | null) => {
      const current = publishedAt === null && post ? post : await store(form.getValues());
      return setWebsitePostPublication(current.id, { expectedVersion: current.version, publishedAt });
    },
    onSuccess: async (saved, publishedAt) => {
      await stored(saved);
      setDialog(null);
      const planned = postStatus(saved, Date.now()).label === 'Planned';
      notify({
        kind: 'success',
        title: publishedAt === null ? 'Post is offline' : planned ? 'Post planned' : 'Post is online',
      });
      settle(saved);
    },
  });
  /** Runs with valid texts; otherwise the page shows the German side, where the missing one is. */
  const withValid = (run: (values: PostValues) => void) =>
    void form.handleSubmit(run, (errors) => {
      setLang('de');
      if (errors.body && !errors.title && !errors.summary) setWriting(true);
    })();

  const color = colors.find((entry) => entry.id === watched.colorId);
  const hex = color?.hex ?? '#ffffff';
  // Without a picture of its own the overview shows the default picture of the colour, if that has one.
  const cover = coverIdOf(watched) ?? color?.defaultImageId ?? null;
  const pending = save.isPending || publication.isPending;
  const texts = [watched.title, watched.summary, watched.body];
  const englishMissing = watched.title.de.trim() !== '' && texts.some((text) => !text.en.trim());
  const publicationDay = new Intl.DateTimeFormat('de-AT', { dateStyle: 'long', timeZone: APP_TIME_ZONE }).format(
    post?.publishedAt ? new Date(post.publishedAt) : undefined,
  );
  const patternField = (
    <Controller
      control={control}
      name="pattern"
      render={({ field }) => (
        <PatternField value={field.value} hex={hex} readOnly={readOnly} onChange={field.onChange} />
      )}
    />
  );

  const actions = (
    <div className="ws-editor__bar">
      {post && canManage && (canPublish || !online) && (
        <Button kind="danger--ghost" onClick={() => setDialog('delete')}>
          Delete post
        </Button>
      )}
      {!readOnly && (
        <Button
          kind={online || !canPublish ? 'primary' : 'tertiary'}
          disabled={pending || (Boolean(post) && !isDirty)}
          onClick={() => withValid((values) => save.mutate(values))}
        >
          {save.isPending ? 'Saving…' : online ? 'Save' : 'Save draft'}
        </Button>
      )}
      {!online && canPublish && (
        <Button disabled={pending} onClick={() => withValid(() => setDialog('publish'))}>
          Publish
        </Button>
      )}
    </div>
  );

  return (
    <PageShell
      title={post?.title.de ?? 'New post'}
      width="wide"
      breadcrumbs={[{ label: 'Website', to: websitePaths.posts }]}
      actions={actions}
    >
      <div className="ws-stack">
        {post && readOnly && canManage && <PublishRightNote />}
        <SaveError error={save.error} onReload={onReload} />
        {dialog !== 'publish' && <SaveError error={publication.error} onReload={onReload} />}
        <div className="ws-editor">
          <figure className="ws-site" aria-label="Post as the website shows it">
            <div className="ws-site__bar">
              <span className="ws-site__path">/aktuelles/{post?.slug ?? '…'}</span>
              {lang === 'de' && englishMissing && <span className="ws-secondary">English missing</span>}
              <ContentSwitcher
                size="sm"
                aria-label="Language"
                selectedIndex={lang === 'de' ? 0 : 1}
                onChange={({ name }) => setLang(name as Lang)}
              >
                <Switch name="de" text="Deutsch" />
                <Switch name="en" text="English" />
              </ContentSwitcher>
            </div>
            <div className="ws-site__page" lang={lang}>
              <div className="ws-site__head" style={{ background: hex, color: textOn(hex) } as CSSProperties}>
                <div>
                  <p className="ws-site__mono">{publicationDay}</p>
                  <InlineText
                    control={control}
                    name="title"
                    lang={lang}
                    label="Title"
                    missing="Enter the German title"
                    placeholder="Titel"
                    maxLength={150}
                    readOnly={readOnly}
                    className="ws-site__title"
                  />
                </div>
                {watched.imageId ? (
                  <img src={imageUrl(watched.imageId)} alt="" />
                ) : (
                  <PatternView pattern={watched.pattern} hex={hex} />
                )}
              </div>
              <div className="ws-site__text">
                <BodyField
                  key={lang}
                  control={control}
                  lang={lang}
                  readOnly={readOnly}
                  writing={writing}
                  onWriting={setWriting}
                />
                {watched.linkLabel.de && (
                  <span className="ws-site__button">
                    {(lang === 'en' && watched.linkLabel.en) || watched.linkLabel.de}
                  </span>
                )}
              </div>
            </div>
          </figure>
          <Stack gap={6}>
            <Panel>
              <h2 className="ws-section-title">Picture</h2>
              <PictureField
                form={form}
                lang={lang}
                readOnly={readOnly}
                onUploaded={(id) => uploaded.current.push(id)}
              />
              <Controller
                control={control}
                name="colorId"
                render={({ field }) => (
                  <ColorSwatches colors={colors} value={field.value} readOnly={readOnly} onChange={field.onChange} />
                )}
              />
              {!watched.imageId && patternField}
            </Panel>
            <Panel>
              <h2 className="ws-section-title">In the overview</h2>
              <div className="ws-card" lang={lang}>
                {cover ? (
                  <img className="ws-card__cover" src={imageUrl(cover)} alt="" />
                ) : (
                  <PatternView className="ws-card__cover" pattern={watched.pattern} hex={hex} />
                )}
                <p className="ws-site__mono">{publicationDay}</p>
                <p className="ws-card__title">{(lang === 'en' && watched.title.en) || watched.title.de || 'Titel'}</p>
                <InlineText
                  control={control}
                  name="summary"
                  lang={lang}
                  label="Short text for the overview"
                  missing="Enter the German short text"
                  placeholder="Ein, zwei Sätze"
                  maxLength={500}
                  readOnly={readOnly}
                />
              </div>
              <CoverField form={form} readOnly={readOnly} onUploaded={(id) => uploaded.current.push(id)} />
              {watched.imageId && watched.coverMode === 'pattern' && patternField}
            </Panel>
            <Panel>
              <h2 className="ws-section-title">Button</h2>
              <ButtonPanel form={form} lang={lang} readOnly={readOnly} />
            </Panel>
            {post?.publishedAt && (
              <Panel>
                <h2 className="ws-section-title">Online</h2>
                <p>
                  {postStatus(post, Date.now()).label === 'Planned' ? 'Appears on' : 'Since'}{' '}
                  {formatDateTime(post.publishedAt)}
                </p>
                {canPublish && (
                  <div className="ws-editor__bar">
                    <Button
                      size="md"
                      kind="tertiary"
                      disabled={pending}
                      onClick={() => withValid(() => setDialog('publish'))}
                    >
                      Change date
                    </Button>
                    <Button
                      size="md"
                      kind="tertiary"
                      disabled={pending || isDirty}
                      onClick={() => publication.mutate(null)}
                    >
                      Take offline
                    </Button>
                  </div>
                )}
              </Panel>
            )}
          </Stack>
        </div>
      </div>
      {dialog === 'publish' && (
        <PublishDialog
          current={post?.publishedAt ?? null}
          pending={publication.isPending}
          error={publication.error}
          onClose={() => {
            publication.reset();
            setDialog(null);
          }}
          onPublish={(at) => publication.mutate(at)}
        />
      )}
      {dialog === 'delete' && post && (
        <DeletePostDialog
          post={post}
          onClose={() => setDialog(null)}
          onDeleted={() => {
            form.reset(form.getValues());
            guard.bypassAfterSubmit(() => void navigate(websitePaths.posts));
          }}
        />
      )}
      <UnsavedChangesDialog guard={guard} />
    </PageShell>
  );
}

const germanRequired = (message: string) => ({
  validate: (value: TextDraft) => value.de.trim() !== '' || message,
});

/** A text written right where the website shows it: a textarea as tall as its text. */
function InlineText({
  control,
  name,
  lang,
  label,
  missing,
  placeholder,
  maxLength,
  readOnly,
  className = '',
}: {
  control: Control<PostValues>;
  name: 'title' | 'summary';
  lang: Lang;
  label: string;
  missing: string;
  placeholder: string;
  maxLength: number;
  readOnly: boolean;
  className?: string;
}) {
  return (
    <Controller
      control={control}
      name={name}
      rules={germanRequired(missing)}
      render={({ field, fieldState }) => {
        const hint = (lang === 'en' && field.value.de) || placeholder;
        const error = lang === 'de' ? fieldState.error?.message : undefined;
        return (
          <div className={className}>
            <div className="ws-inline-text" data-value={field.value[lang] || hint}>
              <textarea
                ref={field.ref}
                rows={1}
                aria-label={`${label} (${lang === 'de' ? 'German' : 'English'})`}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `post-${name}-error` : undefined}
                maxLength={maxLength}
                readOnly={readOnly}
                placeholder={hint}
                value={field.value[lang]}
                onBlur={field.onBlur}
                // One paragraph: a pasted line break becomes a space.
                onChange={(event) =>
                  field.onChange({ ...field.value, [lang]: event.target.value.replace(/\s*\n\s*/g, ' ') })
                }
              />
            </div>
            {error && (
              <p id={`post-${name}-error`} className="ws-site__error">
                {error}
              </p>
            )}
          </div>
        );
      }}
    />
  );
}

const TOOLS = [
  { label: 'Heading', icon: TextScale, before: '## ', after: '' },
  { label: 'Bold', icon: TextBold, before: '**', after: '**' },
  { label: 'List', icon: ListBulleted, before: '- ', after: '' },
  { label: 'Link', icon: LinkIcon, before: '[', after: '](https://)' },
];

/** The text of the post: rendered like on the website, and as Markdown with a small toolbar while it is written. */
function BodyField({
  control,
  lang,
  readOnly,
  writing,
  onWriting,
}: {
  control: Control<PostValues>;
  lang: Lang;
  readOnly: boolean;
  writing: boolean;
  onWriting: (writing: boolean) => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (writing && opened.current) area.current?.focus();
    opened.current = true;
  }, [writing]);
  return (
    <Controller
      control={control}
      name="body"
      rules={germanRequired('Enter the German text')}
      render={({ field, fieldState }) => {
        const value = field.value[lang];
        const change = (text: string) => field.onChange({ ...field.value, [lang]: text });
        const wrap = (before: string, after: string) => {
          const element = area.current;
          if (!element) return;
          const { selectionStart: start, selectionEnd: end } = element;
          change(`${value.slice(0, start)}${before}${value.slice(start, end)}${after}${value.slice(end)}`);
          requestAnimationFrame(() => {
            element.focus();
            element.setSelectionRange(start + before.length, end + before.length);
          });
        };
        const error = lang === 'de' ? fieldState.error?.message : undefined;
        const shown = value || (lang === 'en' ? field.value.de : '');
        const name = `Text (${lang === 'de' ? 'German' : 'English'})`;
        return (
          <div>
            {writing && !readOnly ? (
              <div className="ws-site__write">
                <div className="ws-site__tools">
                  {TOOLS.map((tool) => (
                    <Button
                      key={tool.label}
                      hasIconOnly
                      size="sm"
                      kind="ghost"
                      iconDescription={tool.label}
                      renderIcon={tool.icon}
                      onClick={() => wrap(tool.before, tool.after)}
                    />
                  ))}
                  <Button size="sm" kind="ghost" onClick={() => onWriting(false)}>
                    Done
                  </Button>
                </div>
                <textarea
                  ref={area}
                  rows={14}
                  aria-label={name}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'post-body-error' : undefined}
                  maxLength={20000}
                  placeholder={(lang === 'en' && field.value.de) || 'Text'}
                  value={value}
                  onBlur={field.onBlur}
                  onChange={(event) => change(event.target.value)}
                />
              </div>
            ) : (
              <div className="ws-site__body">
                {shown ? (
                  // Links are only shown: a click on the text is meant to edit it.
                  <ReactMarkdown components={{ a: ({ children }) => <u>{children}</u> }}>{shown}</ReactMarkdown>
                ) : (
                  <p className="ws-site__empty">Hier steht der Text.</p>
                )}
                {/* Covers the text, so that a click anywhere on it starts writing. */}
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={`Edit text (${lang === 'de' ? 'German' : 'English'})`}
                    onClick={() => onWriting(true)}
                  />
                )}
              </div>
            )}
            {error && (
              <p id="post-body-error" className="ws-site__error">
                {error}
              </p>
            )}
          </div>
        );
      }}
    />
  );
}

function PublishDialog({
  current,
  pending,
  error,
  onClose,
  onPublish,
}: {
  current: string | null;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onPublish: (at: string) => void;
}) {
  useReturnFocus();
  const [mode, setMode] = useState<'now' | 'at'>(current ? 'at' : 'now');
  const [at, setAt] = useState(() => instantToZonedDateTimeValue(current ?? new Date()));
  const [problem, setProblem] = useState<string | null>(null);
  const submit = () => {
    if (mode === 'now') return onPublish(new Date().toISOString());
    if (!isZonedDateTimeValue(at)) return setProblem('Enter a date and a time.');
    try {
      onPublish(zonedDateTimeValueToISO(at));
    } catch (reason) {
      // A time that the change to or from daylight saving time skips or repeats.
      setProblem(errorMessage(reason));
    }
  };
  const message = problem ?? (error ? errorMessage(error) : null);
  return (
    <Modal
      open
      size="sm"
      modalHeading={current ? 'Change the publication date' : 'Publish post'}
      primaryButtonText={pending ? 'Saving…' : mode === 'now' ? 'Publish now' : 'Set date'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={pending}
      onRequestClose={onClose}
      onRequestSubmit={submit}
    >
      <Stack gap={5}>
        <RadioButtonGroup
          legendText="When"
          name="publish-mode"
          orientation="vertical"
          valueSelected={mode}
          onChange={(value) => {
            setProblem(null);
            setMode(value as 'now' | 'at');
          }}
        >
          <RadioButton id="publish-now" value="now" labelText="Now" />
          <RadioButton id="publish-at" value="at" labelText="At a date and time" />
        </RadioButtonGroup>
        {mode === 'at' && (
          <>
            <DateTimeInput id="publish-at-value" labelText="Publication" value={at} onChange={setAt} required />
            <p className="ws-secondary">
              In the future, the post appears by itself then. The website sorts posts by this date.
            </p>
          </>
        )}
        {message && (
          <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={message} />
        )}
      </Stack>
    </Modal>
  );
}
