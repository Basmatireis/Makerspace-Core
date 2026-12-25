import './styles.scss';
import { useState } from 'react';
import {
  Button,
  ContentSwitcher,
  InlineNotification,
  Modal,
  RadioButton,
  RadioButtonGroup,
  Stack,
  Switch,
  TextInput,
} from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm, useWatch } from 'react-hook-form';
import ReactMarkdown from 'react-markdown';
import { useNavigate, useParams } from 'react-router-dom';
import type { WebsiteColor, WebsitePost, WebsitePostPattern } from '../../api/generated/models';
import {
  createWebsitePost,
  deleteWebsitePost,
  setWebsitePostPublication,
  updateWebsitePost,
} from '../../api/generated/website/website';
import { DateTimeInput } from '../../app/DateInput';
import { instantToZonedDateTimeValue, isZonedDateTimeValue, zonedDateTimeValueToISO } from '../../app/dateTime';
import { PageShell } from '../../app/PageShell';
import { InlineLoadingState } from '../../app/PageState';
import { useNotify } from '../../app/toasts';
import { UnsavedChangesDialog } from '../../app/UnsavedChangesDialog';
import { useUnsavedChanges } from '../../app/useUnsavedChanges';
import { imageUrl } from './imageUpload';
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
import {
  ButtonFields,
  ColorSelect,
  DeleteDialog,
  ImagePicker,
  Panel,
  PublishRightNote,
  QueryBoundary,
  SaveError,
  StatusTag,
  TextPair,
} from './parts';
import { PatternSelect } from './PatternSelect';
import { websitePaths } from './paths';
import { colorsQuery, postQuery, websiteKeys } from './queries';

type Values = {
  title: TextDraft;
  summary: TextDraft;
  body: TextDraft;
  linkLabel: TextDraft;
  linkUrl: string;
  slug: string;
  colorId: string | null;
  bannerImageId: string | null;
  coverImageId: string | null;
  pattern: WebsitePostPattern | null;
};

const valuesOf = (post?: WebsitePost): Values => ({
  title: textDraft(post?.title),
  summary: textDraft(post?.summary),
  body: textDraft(post?.body),
  linkLabel: textDraft(post?.linkLabel),
  linkUrl: post?.linkUrl ?? '',
  slug: post?.slug ?? '',
  colorId: post?.colorId ?? null,
  bannerImageId: post?.bannerImageId ?? null,
  coverImageId: post?.coverImageId ?? null,
  pattern: post?.pattern ?? null,
});

const requestOf = (values: Values) => ({
  title: textRequest(values.title),
  summary: textRequest(values.summary),
  body: textRequest(values.body),
  linkLabel: optionalTextRequest(values.linkLabel),
  linkUrl: optionalLine(values.linkUrl),
  bannerImageId: values.bannerImageId,
  coverImageId: values.coverImageId,
  pattern: values.pattern,
  // Left out, the server chooses both for a new post and keeps them for an existing one.
  ...(values.slug.trim() ? { slug: values.slug.trim() } : {}),
  ...(values.colorId ? { colorId: values.colorId } : {}),
});

/** `/website/posts/new` and `/website/posts/:postId`. */
export function PostEditorPage() {
  const { postId } = useParams();
  // The form starts from fresh data, not from what an earlier visit left in the cache.
  const post = useQuery({ ...postQuery(postId ?? ''), enabled: postId !== undefined, refetchOnMount: 'always' });
  const colors = useQuery(colorsQuery());
  // Loading the current version after a conflict starts the editor again.
  const [round, setRound] = useState(0);
  const page = (
    <QueryBoundary query={colors} label="colours">
      <PostEditor
        key={`${postId ?? 'new'}-${round}`}
        loaded={post.data}
        colors={colors.data?.items ?? []}
        onReload={() => void post.refetch().then(() => setRound((current) => current + 1))}
      />
    </QueryBoundary>
  );
  if (postId === undefined || (post.data && post.isFetchedAfterMount)) return page;
  return (
    <PageShell title="Post" breadcrumbs={[{ label: 'Website' }, { label: 'Posts', to: websitePaths.posts }]}>
      <QueryBoundary query={post} label="post">
        <InlineLoadingState label="Loading post" />
      </QueryBoundary>
    </PageShell>
  );
}

function PostEditor({
  loaded,
  colors,
  onReload,
}: {
  loaded?: WebsitePost;
  colors: readonly WebsiteColor[];
  onReload: () => void;
}) {
  const navigate = useNavigate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const { canManage, canPublish } = useWebsiteRights();
  // The version these edits started from; a refetch in the background must not replace it.
  const [post, setPost] = useState(loaded);
  const [preview, setPreview] = useState(false);
  const [dialog, setDialog] = useState<'publish' | 'delete' | null>(null);
  const form = useForm<Values>({ defaultValues: valuesOf(post) });
  const { isDirty } = form.formState;
  const watched = useWatch({ control: form.control });
  const readOnly = post?.publishedAt ? !canPublish : !canManage;
  const guard = useUnsavedChanges({ isDirty });

  const stored = async (saved: WebsitePost) => {
    setPost(saved);
    queryClient.setQueryData(websiteKeys.post(saved.id), saved);
    await queryClient.invalidateQueries({ queryKey: websiteKeys.posts() });
  };
  const save = useMutation({
    mutationFn: (values: Values) =>
      post
        ? updateWebsitePost(post.id, { expectedVersion: post.version, ...requestOf(values) })
        : createWebsitePost(requestOf(values)),
    onSuccess: async (saved) => {
      await stored(saved);
      form.reset(valuesOf(saved));
      notify({ kind: 'success', title: post ? 'Post saved' : 'Draft created' });
      if (!post) guard.bypassAfterSubmit(() => void navigate(websitePaths.post(saved.id), { replace: true }));
    },
  });
  const publication = useMutation({
    mutationFn: (publishedAt: string | null) =>
      setWebsitePostPublication(post?.id ?? '', { expectedVersion: post?.version ?? 0, publishedAt }),
    onSuccess: async (saved, publishedAt) => {
      await stored(saved);
      setDialog(null);
      notify({
        kind: 'success',
        title:
          publishedAt === null
            ? 'Post withdrawn'
            : postStatus(saved, Date.now()).label === 'Planned'
              ? 'Post planned'
              : 'Post published',
      });
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteWebsitePost(post?.id ?? '', { expectedVersion: post?.version ?? 0 }),
    onSuccess: () => {
      form.reset(form.getValues());
      queryClient.removeQueries({ queryKey: websiteKeys.post(post?.id ?? '') });
      void queryClient.invalidateQueries({ queryKey: websiteKeys.posts() });
      guard.bypassAfterSubmit(() => void navigate(websitePaths.posts));
    },
  });

  const color = colors.find((entry) => entry.id === watched.colorId);
  const cover = watched.coverImageId ?? color?.defaultImageId ?? null;
  const actions = (
    <div className="ws-editor__bar">
      {post && canManage && (canPublish || !post.publishedAt) && (
        <Button kind="danger--ghost" onClick={() => setDialog('delete')}>
          Delete
        </Button>
      )}
      {!readOnly && (
        <Button
          kind="primary"
          disabled={save.isPending || (Boolean(post) && !isDirty)}
          onClick={() =>
            void form.handleSubmit(
              (values) => save.mutate(values),
              // The message stands at the field, which the preview hides.
              () => setPreview(false),
            )()
          }
        >
          {save.isPending ? 'Saving…' : post ? 'Save' : 'Create draft'}
        </Button>
      )}
    </div>
  );

  return (
    <PageShell
      title={post?.title.de ?? 'New post'}
      width="wide"
      breadcrumbs={[{ label: 'Website' }, { label: 'Posts', to: websitePaths.posts }]}
      actions={actions}
    >
      <div className="ws-stack">
        {post && readOnly && canManage && <PublishRightNote />}
        <SaveError error={save.error} onReload={onReload} />
        <div className="ws-editor">
          <Panel>
            <TextPair
              control={form.control}
              name="title"
              id="post-title"
              label="Title"
              maxLength={150}
              required
              readOnly={readOnly}
            />
            <TextPair
              control={form.control}
              name="summary"
              id="post-summary"
              label="Short text"
              maxLength={500}
              rows={3}
              required
              readOnly={readOnly}
              helperText="Shown in the overview"
            />
            <BodyField form={form} readOnly={readOnly} preview={preview} onPreview={setPreview} />
            <section>
              <h2 className="ws-section-title">Button</h2>
              <ButtonFields
                control={form.control}
                id="post-link"
                label="linkLabel"
                target="linkUrl"
                readOnly={readOnly}
              />
            </section>
          </Panel>
          <Stack gap={6}>
            <Panel>
              <Stack gap={5}>
                <h2 className="ws-section-title">Publication</h2>
                <StatusTag status={postStatus({ publishedAt: post?.publishedAt ?? null }, Date.now())} />
                {!post && <p className="ws-secondary">Create the draft first, then publish or plan it.</p>}
                {post && !canPublish && (
                  <p className="ws-secondary">Publishing needs the permission to publish on the website.</p>
                )}
                {post && canPublish && (
                  <>
                    {isDirty && <p className="ws-secondary">Save your changes first.</p>}
                    <div className="ws-editor__bar">
                      <Button size="md" kind="tertiary" disabled={isDirty} onClick={() => setDialog('publish')}>
                        {post.publishedAt ? 'Change date' : 'Publish'}
                      </Button>
                      {post.publishedAt && (
                        <Button
                          size="md"
                          kind="ghost"
                          disabled={isDirty || publication.isPending}
                          onClick={() => publication.mutate(null)}
                        >
                          Withdraw
                        </Button>
                      )}
                    </div>
                    {publication.isError && dialog !== 'publish' && (
                      <SaveError error={publication.error} onReload={onReload} />
                    )}
                  </>
                )}
              </Stack>
            </Panel>
            <Panel>
              <Stack gap={5}>
                <h2 className="ws-section-title">Look</h2>
                <Controller
                  control={form.control}
                  name="colorId"
                  render={({ field }) => (
                    <ColorSelect
                      id="post-color"
                      colors={colors}
                      value={field.value}
                      random={!post}
                      readOnly={readOnly}
                      onChange={field.onChange}
                    />
                  )}
                />
                <Controller
                  control={form.control}
                  name="bannerImageId"
                  render={({ field }) => (
                    <ImagePicker
                      id="post-banner"
                      label="Banner image"
                      helperText="Takes the place of the colour"
                      value={field.value}
                      readOnly={readOnly}
                      onChange={field.onChange}
                    />
                  )}
                />
                <Controller
                  control={form.control}
                  name="coverImageId"
                  render={({ field }) => (
                    <ImagePicker
                      id="post-cover"
                      label="Cover image"
                      helperText="Without one the website shows the default image of the colour, or a pattern"
                      value={field.value}
                      readOnly={readOnly}
                      onChange={field.onChange}
                    />
                  )}
                />
                {!watched.coverImageId && cover && (
                  <div className="ws-look">
                    <p className="ws-secondary">Default image of this colour:</p>
                    <img className="ws-image-picker__preview" src={imageUrl(cover)} alt="" loading="lazy" />
                  </div>
                )}
                {!cover && (
                  <Controller
                    control={form.control}
                    name="pattern"
                    render={({ field }) => (
                      <PatternSelect
                        value={field.value}
                        hex={color?.hex}
                        readOnly={readOnly}
                        onChange={field.onChange}
                      />
                    )}
                  />
                )}
              </Stack>
            </Panel>
            <Panel>
              <TextInput
                id="post-slug"
                labelText="Address"
                helperText={
                  post
                    ? 'The last part of the page address. Changing it breaks links to the old one.'
                    : 'The last part of the page address. Empty makes it from the title.'
                }
                maxLength={100}
                readOnly={readOnly}
                invalid={Boolean(form.formState.errors.slug)}
                invalidText="Use lowercase letters, digits and single hyphens"
                {...form.register('slug', {
                  validate: (value) => value.trim() === '' || /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value.trim()),
                })}
              />
            </Panel>
          </Stack>
        </div>
      </div>
      {dialog === 'publish' && post && (
        <PublishDialog
          current={post.publishedAt}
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
        <DeleteDialog
          title="Delete post"
          mutation={remove}
          onClose={() => {
            remove.reset();
            setDialog(null);
          }}
        >
          <p>“{post.title.de}” disappears from the website and from this list.</p>
        </DeleteDialog>
      )}
      <UnsavedChangesDialog guard={guard} />
    </PageShell>
  );
}

function BodyField({
  form,
  readOnly,
  preview,
  onPreview,
}: {
  form: ReturnType<typeof useForm<Values>>;
  readOnly: boolean;
  preview: boolean;
  onPreview: (preview: boolean) => void;
}) {
  const body = useWatch({ control: form.control, name: 'body' });
  return (
    <div className="ws-stack ws-stack--tight">
      <ContentSwitcher
        size="sm"
        aria-label="Text view"
        selectedIndex={preview ? 1 : 0}
        onChange={({ name }) => onPreview(name === 'preview')}
      >
        <Switch name="write" text="Write" />
        <Switch name="preview" text="Preview" />
      </ContentSwitcher>
      {/* Hidden instead of unmounted, so that the fields keep their registration and undo history. */}
      <div className="ws-body-fields" hidden={preview}>
        <TextPair
          control={form.control}
          name="body"
          id="post-body"
          label="Text"
          maxLength={20000}
          rows={16}
          required
          readOnly={readOnly}
          helperText="Markdown: ## heading, **bold**, - list, [text](https://…)"
        />
      </div>
      {preview && (
        <div className="ws-form-row ws-body-fields">
          <div className="markdown-content" lang="de">
            <ReactMarkdown>{body.de || '_Kein Text_'}</ReactMarkdown>
          </div>
          <div className="markdown-content" lang="en">
            <ReactMarkdown>{body.en || '_No English text; the website shows the German one._'}</ReactMarkdown>
          </div>
        </div>
      )}
    </div>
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
