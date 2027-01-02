import { useState } from 'react';
import { Button, CodeSnippet, Link as CarbonLink, TextInput } from '@carbon/react';
import { FolderMoveTo, PresentationFile, TrashCan } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { deleteMediaFolder, renameMediaFolder, updateMedia } from '../../api/generated/media/media';
import type { MediaCaption, MediaItem, MediaUse } from '../../api/generated/models';
import { DetailPanel, DetailPanelHead, DetailPanelSection } from '../../app/components/DetailPanel';
import { formatDate } from '../../app/dateTime';
import { useNotify } from '../../app/toasts';
import { fontCss } from '../signage/helpers';
import {
  countOf,
  errorMessage,
  factsOf,
  isStaleWrite,
  kindOfUse,
  mediaContentUrl,
  mediaQuery,
  pageOfUse,
  ROOT_LABEL,
  useMediaRights,
  useRefreshMedia,
  type Library,
} from './library';
import { Thumb } from './parts';

/** A text that is stored when the person leaves the field or presses Enter. */
function DirectField({
  id,
  label,
  helperText,
  value,
  maxLength,
  required = false,
  readOnly,
  onStore,
}: {
  id: string;
  label: string;
  helperText?: string;
  value: string;
  maxLength: number;
  required?: boolean;
  readOnly: boolean;
  onStore: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const missing = required && draft.trim() === '';
  const store = () => {
    if (!readOnly && !missing && draft.trim() !== value) onStore(draft.trim());
  };
  return (
    <TextInput
      id={id}
      labelText={label}
      helperText={helperText}
      maxLength={maxLength}
      readOnly={readOnly}
      value={draft}
      invalid={missing}
      invalidText="Enter a name"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={store}
      onKeyDown={(event) => {
        // Leaving the field stores it.
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}

const CAPTIONS = [
  { key: 'de', label: 'Caption (German)', helperText: undefined },
  { key: 'en', label: 'Caption (English)', helperText: 'The big word on posters that show the folder' },
] as const;

function UseList({ uses, through }: { uses: readonly MediaUse[]; through?: readonly MediaUse[] }) {
  const row = (use: MediaUse, note: string) => {
    const page = pageOfUse(use);
    return (
      <li key={`${use.kind}-${use.id}`}>
        {page ? (
          <CarbonLink as={Link} to={page}>
            {use.name}
          </CarbonLink>
        ) : (
          <span>{kindOfUse(use)}</span>
        )}
        {(page || note) && <small>{[page && kindOfUse(use), note].filter(Boolean).join(', ')}</small>}
      </li>
    );
  };
  return (
    <ul className="md-uses">
      {uses.map((use) => row(use, ''))}
      {through?.map((use) => row(use, 'through the folder'))}
    </ul>
  );
}

export function FilePanel({
  item,
  library,
  onMove,
  onDelete,
}: {
  item: MediaItem;
  library: Library;
  onMove: () => void;
  onDelete: () => void;
}) {
  const { canManage } = useMediaRights();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const refresh = useRefreshMedia();
  const update = useMutation({
    // One change after the other, each on what the one before stored.
    scope: { id: `media-${item.id}` },
    mutationFn: async (change: { name?: string; caption?: Partial<MediaCaption>; credit?: string | null }) => {
      const current =
        queryClient.getQueryData(mediaQuery().queryKey)?.items.find((entry) => entry.id === item.id) ?? item;
      const stored = await updateMedia(item.id, {
        expectedVersion: current.version,
        name: current.name,
        alt: current.alt,
        credit: current.credit,
        creditUrl: current.creditUrl,
        license: current.license,
        licenseUrl: current.licenseUrl,
        ...change,
        caption: { ...current.caption, ...change.caption },
      });
      queryClient.setQueryData(
        mediaQuery().queryKey,
        (all) => all && { ...all, items: all.items.map((entry) => (entry.id === stored.id ? stored : entry)) },
      );
    },
    onSuccess: () => notify({ kind: 'success', title: 'Saved' }),
    onError: (error) =>
      notify({
        kind: 'error',
        title: 'Not saved',
        subtitle: isStaleWrite(error) ? 'Somebody else changed it. Try again.' : errorMessage(error),
      }),
    onSettled: refresh,
  });
  const through = library.shownByFolder(item) ? library.usesOf(item.folderId) : [];
  const used = item.uses.length > 0;
  return (
    <DetailPanel>
      <DetailPanelHead
        title={item.name}
        meta={factsOf(item)}
        secondary={`Uploaded ${formatDate(item.createdAt)}${item.createdByName ? ` by ${item.createdByName}` : ''}`}
      />
      <div className="md-preview">
        {item.kind === 'video' ? (
          <video className="md-thumb" src={mediaContentUrl(item.id, item.sha256)} controls muted preload="metadata" />
        ) : (
          <Thumb item={item} />
        )}
      </div>
      {item.kind === 'font' && (
        <DetailPanelSection title="Use in CSS">
          <CodeSnippet type="inline" feedback="Copied">
            {fontCss(item.name)}
          </CodeSnippet>
        </DetailPanelSection>
      )}
      <DetailPanelSection title="Used in">
        {!used && through.length === 0 ? (
          <p className="md-quiet">Nowhere yet</p>
        ) : (
          <UseList uses={item.uses} through={through} />
        )}
      </DetailPanelSection>
      <DetailPanelSection
        title="Folder"
        action={
          canManage && (
            <Button kind="ghost" size="sm" renderIcon={FolderMoveTo} onClick={onMove}>
              Move
            </Button>
          )
        }
      >
        <p className="md-body">{library.label(item.folderId)}</p>
      </DetailPanelSection>
      {/* Keyed by what is stored, so that a change by somebody else reaches the field. */}
      <DirectField
        key={`name-${item.name}`}
        id="media-name"
        label="Name"
        maxLength={150}
        required
        readOnly={!canManage}
        value={item.name}
        onStore={(name) => update.mutate({ name })}
      />
      {item.kind === 'image' &&
        CAPTIONS.map(({ key, label, helperText }) => (
          <DirectField
            key={`caption-${key}-${item.caption[key]}`}
            id={`media-caption-${key}`}
            label={label}
            helperText={helperText}
            maxLength={80}
            readOnly={!canManage}
            value={item.caption[key]}
            onStore={(text) => update.mutate({ caption: { [key]: text } })}
          />
        ))}
      {item.kind === 'image' && (
        <DirectField
          key={`credit-${item.credit}`}
          id="media-credit"
          label="Photo by"
          helperText="Shown on the website"
          maxLength={150}
          readOnly={!canManage}
          value={item.credit ?? ''}
          onStore={(credit) => update.mutate({ credit: credit || null })}
        />
      )}
      {canManage && (
        <div>
          <Button kind="danger--ghost" size="md" renderIcon={TrashCan} disabled={used} onClick={onDelete}>
            Delete
          </Button>
          {used && <p className="md-quiet">Can be deleted once nothing uses it.</p>}
        </div>
      )}
    </DetailPanel>
  );
}

export function FolderPanel({
  id,
  library,
  onRemoved,
}: {
  id: string | null;
  library: Library;
  onRemoved: (parent: string | null) => void;
}) {
  const { canManage } = useMediaRights();
  const notify = useNotify();
  const refresh = useRefreshMedia();
  const folder = library.folder(id);
  const failed = (title: string) => (error: Error) => notify({ kind: 'error', title, subtitle: errorMessage(error) });
  const rename = useMutation({
    mutationFn: (name: string) => renameMediaFolder(id ?? '', { name }),
    onSuccess: () => notify({ kind: 'success', title: 'Folder renamed' }),
    onError: failed('Folder not renamed'),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: () => deleteMediaFolder(id ?? ''),
    onSuccess: async () => {
      const parent = folder?.parentId ?? null;
      onRemoved(parent);
      await refresh();
      notify({ kind: 'success', title: 'Folder removed', subtitle: `Its files are now in ${library.label(parent)}.` });
    },
    onError: failed('Folder not removed'),
  });
  if (!folder)
    return (
      <DetailPanel>
        <DetailPanelHead
          title={ROOT_LABEL}
          meta={countOf(library.items.length, 'file')}
          secondary="Everything the screens, the website and announcements use"
        />
        <p className="md-quiet">Select a file to see where it is used, or open a folder.</p>
      </DetailPanel>
    );
  const shown = folder.uses.length > 0;
  const pictures = library.inside(folder.id).filter((item) => item.kind === 'image').length;
  return (
    <DetailPanel>
      <DetailPanelHead
        title={folder.name}
        meta={countOf(library.inside(folder.id).length, 'file')}
        secondary="Folder"
      />
      <DetailPanelSection title="On screens">
        {shown ? (
          <>
            <p className="md-shown">
              <PresentationFile size={20} />
              <span>
                {pictures === 1 ? 'The picture' : `The ${pictures} pictures`} of this folder{' '}
                {pictures === 1 ? 'is' : 'are'} shown by:
              </span>
            </p>
            <UseList uses={folder.uses} />
            <p className="md-quiet">
              Add or remove a picture and the displays follow by themselves. The order is by name.
            </p>
          </>
        ) : (
          <p className="md-quiet">
            No screen shows this folder. Choose it in a slideshow or poster under Signage › Screens.
          </p>
        )}
      </DetailPanelSection>
      <DirectField
        key={folder.name}
        id="media-folder-rename"
        label="Name"
        maxLength={100}
        required
        readOnly={!canManage}
        value={folder.name}
        onStore={(name) => rename.mutate(name)}
      />
      {canManage && (
        <div>
          <Button
            kind="danger--ghost"
            size="md"
            renderIcon={TrashCan}
            disabled={shown || remove.isPending}
            onClick={() => remove.mutate()}
          >
            Remove folder
          </Button>
          <p className="md-quiet">
            {shown ? 'Can be removed once no screen shows it.' : 'Its files are kept and move one level up.'}
          </p>
        </div>
      )}
    </DetailPanel>
  );
}
