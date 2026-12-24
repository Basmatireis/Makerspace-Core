import './styles.scss';
import { useState } from 'react';
import {
  Button,
  IconButton,
  InlineNotification,
  Modal,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  Toggle,
} from '@carbon/react';
import { Add, Edit, TrashCan } from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm, useWatch } from 'react-hook-form';
import type { WebsiteColor, WebsiteNotice } from '../../api/generated/models';
import { createWebsiteNotice, deleteWebsiteNotice, updateWebsiteNotice } from '../../api/generated/website/website';
import { DateTimeInput } from '../../app/DateInput';
import {
  formatDateTime,
  instantToZonedDateTimeValue,
  isZonedDateTimeValue,
  zonedDateTimeValueToISO,
} from '../../app/dateTime';
import { useNow } from '../../app/useNow';
import { PageShell } from '../../app/PageShell';
import { EmptyState } from '../../app/PageState';
import { RowActions } from '../../app/RowActions';
import {
  currentNotice,
  noticeStatus,
  optionalLine,
  optionalTextRequest,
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
  QueryBoundary,
  SaveError,
  StatusTag,
  TextPair,
} from './parts';
import { colorsQuery, noticesQuery, websiteKeys } from './queries';

export function NoticesPage() {
  const { canManage, canPublish } = useWebsiteRights();
  const now = useNow(30_000);
  const notices = useQuery(noticesQuery());
  const colors = useQuery(colorsQuery());
  const [editing, setEditing] = useState<WebsiteNotice | 'new' | null>(null);
  const [deleting, setDeleting] = useState<WebsiteNotice | null>(null);
  const items = notices.data?.items ?? [];
  const shown = currentNotice(items, now);
  const newButton =
    canManage && colors.data ? (
      <Button renderIcon={Add} onClick={() => setEditing('new')}>
        New notice
      </Button>
    ) : undefined;

  return (
    <PageShell title="Notices" width="wide" breadcrumbs={[{ label: 'Website' }]} actions={newButton}>
      <div className="ws-stack">
        <p className="ws-intro">
          A notice is a banner with a short text beside it, on top of Aktuelles and on the home page. If several are
          active, the website shows the one that started last.
        </p>
        <QueryBoundary query={notices} label="notices">
          {items.length === 0 ? (
            <EmptyState
              title="No notices yet"
              description="For example “Closed between Christmas and New Year”."
              action={newButton}
            />
          ) : (
            <TableContainer>
              <Table aria-label="Notices">
                <TableHead>
                  <TableRow>
                    <TableHeader>Title</TableHeader>
                    <TableHeader>Status</TableHeader>
                    <TableHeader className="ws-hide-narrow">From</TableHeader>
                    <TableHeader className="ws-hide-narrow">Until</TableHeader>
                    <TableHeader>Actions</TableHeader>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((notice) => (
                    <TableRow key={notice.id}>
                      <TableCell>{notice.title.de}</TableCell>
                      <TableCell>
                        <StatusTag
                          status={{
                            ...noticeStatus(notice, now),
                            detail: notice.id === shown?.id ? 'On the website now' : undefined,
                          }}
                        />
                      </TableCell>
                      <TableCell className="ws-hide-narrow">{formatDateTime(notice.startsAt)}</TableCell>
                      <TableCell className="ws-hide-narrow">{formatDateTime(notice.endsAt)}</TableCell>
                      <TableCell>
                        {(notice.published ? canPublish : canManage) && colors.data && (
                          <RowActions label={`Actions for ${notice.title.de}`}>
                            <IconButton label="Edit" kind="ghost" size="sm" onClick={() => setEditing(notice)}>
                              <Edit />
                            </IconButton>
                            <IconButton label="Delete" kind="ghost" size="sm" onClick={() => setDeleting(notice)}>
                              <TrashCan />
                            </IconButton>
                          </RowActions>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </QueryBoundary>
      </div>
      {editing && (
        <NoticeModal
          key={editing === 'new' ? 'new' : editing.id}
          notice={editing === 'new' ? undefined : editing}
          colors={colors.data?.items ?? []}
          canPublish={canPublish}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && <DeleteNotice notice={deleting} onClose={() => setDeleting(null)} />}
    </PageShell>
  );
}

function DeleteNotice({ notice, onClose }: { notice: WebsiteNotice; onClose: () => void }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => deleteWebsiteNotice(notice.id, { expectedVersion: notice.version }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: websiteKeys.notices() });
      onClose();
    },
    // An outdated version: the next try starts from the current one.
    onError: () => queryClient.invalidateQueries({ queryKey: websiteKeys.notices() }),
  });
  return (
    <DeleteDialog title="Delete notice" mutation={remove} onClose={onClose}>
      <p>“{notice.title.de}” disappears from the website and from this list.</p>
    </DeleteDialog>
  );
}

type Values = {
  title: TextDraft;
  description: TextDraft;
  linkLabel: TextDraft;
  linkUrl: string;
  colorId: string | null;
  bannerImageId: string | null;
  published: boolean;
  startsAt: string;
  endsAt: string;
};

function periodProblem(startsAt: string, endsAt: string): string | null {
  if (!isZonedDateTimeValue(startsAt) || !isZonedDateTimeValue(endsAt)) return 'Enter date and time for both.';
  // Both are local values of one zone in ISO order, so they compare as text.
  return endsAt > startsAt ? null : 'The end must be after the start.';
}

function NoticeModal({
  notice,
  colors,
  canPublish,
  onClose,
}: {
  notice?: WebsiteNotice;
  colors: readonly WebsiteColor[];
  canPublish: boolean;
  onClose: () => void;
}) {
  useReturnFocus();
  const queryClient = useQueryClient();
  const form = useForm<Values>({
    defaultValues: {
      title: textDraft(notice?.title),
      description: textDraft(notice?.description),
      linkLabel: textDraft(notice?.linkLabel),
      linkUrl: notice?.linkUrl ?? '',
      colorId: notice?.colorId ?? null,
      bannerImageId: notice?.bannerImageId ?? null,
      published: notice?.published ?? canPublish,
      startsAt: instantToZonedDateTimeValue(notice?.startsAt ?? new Date()),
      endsAt: notice ? instantToZonedDateTimeValue(notice.endsAt) : '',
    },
  });
  const watched = useWatch({ control: form.control });
  const save = useMutation({
    mutationFn: async (values: Values) => {
      const request = {
        title: textRequest(values.title),
        description: textRequest(values.description),
        linkLabel: optionalTextRequest(values.linkLabel),
        linkUrl: optionalLine(values.linkUrl),
        bannerImageId: values.bannerImageId,
        published: values.published,
        startsAt: zonedDateTimeValueToISO(values.startsAt),
        endsAt: zonedDateTimeValueToISO(values.endsAt),
        ...(values.colorId ? { colorId: values.colorId } : {}),
      };
      return notice
        ? updateWebsiteNotice(notice.id, { expectedVersion: notice.version, ...request })
        : createWebsiteNotice(request);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: websiteKeys.notices() });
      onClose();
    },
  });
  const color = colors.find((entry) => entry.id === watched.colorId);
  const period = form.formState.errors.endsAt?.message;

  return (
    <Modal
      open
      size="lg"
      modalHeading={notice ? 'Edit notice' : 'New notice'}
      modalLabel="Website"
      primaryButtonText={save.isPending ? 'Saving…' : notice ? 'Save' : 'Create notice'}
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
        <TextPair control={form.control} name="title" id="notice-title" label="Title" maxLength={150} required />
        <TextPair
          control={form.control}
          name="description"
          id="notice-description"
          label="Description"
          maxLength={1000}
          rows={4}
          required
          helperText="Shown to the right of the banner"
        />
        <div className="ws-form-row">
          <Controller
            control={form.control}
            name="startsAt"
            render={({ field }) => (
              <DateTimeInput
                id="notice-starts"
                labelText="Start"
                value={field.value}
                onChange={field.onChange}
                required
              />
            )}
          />
          <Controller
            control={form.control}
            name="endsAt"
            rules={{ validate: (value, values) => periodProblem(values.startsAt, value) ?? true }}
            render={({ field }) => (
              <DateTimeInput id="notice-ends" labelText="End" value={field.value} onChange={field.onChange} required />
            )}
          />
        </div>
        {period && (
          <InlineNotification kind="error" lowContrast hideCloseButton title="Check the period" subtitle={period} />
        )}
        <ButtonFields control={form.control} id="notice-link" label="linkLabel" target="linkUrl" />
        <div className="ws-form-row">
          <Controller
            control={form.control}
            name="colorId"
            render={({ field }) => (
              <ColorSelect
                id="notice-color"
                colors={colors}
                value={field.value}
                random={!notice}
                onChange={field.onChange}
              />
            )}
          />
          <Controller
            control={form.control}
            name="bannerImageId"
            render={({ field }) => (
              <ImagePicker
                id="notice-banner"
                label="Banner image"
                helperText="Takes the place of the colour"
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
        </div>
        {!watched.bannerImageId && color && (
          <div className="ws-look">
            <p className="ws-secondary">Banner</p>
            <div className="ws-look__banner" style={{ background: color.hex }} />
          </div>
        )}
        <Controller
          control={form.control}
          name="published"
          render={({ field }) => (
            <Toggle
              id="notice-published"
              labelText="Show on the website during this period"
              labelA="No, keep as draft"
              labelB="Yes"
              toggled={field.value}
              disabled={!canPublish}
              onToggle={field.onChange}
            />
          )}
        />
        {!canPublish && <p className="ws-secondary">Publishing needs the permission to publish on the website.</p>}
        <SaveError
          error={save.error}
          onReload={() => {
            void queryClient.invalidateQueries({ queryKey: websiteKeys.notices() });
            onClose();
          }}
        />
      </div>
    </Modal>
  );
}
