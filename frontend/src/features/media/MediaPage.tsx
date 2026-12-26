import './media.scss';
import { useRef, useState, type ReactNode } from 'react';
import { Button, Dropdown, Modal, RadioButton, RadioButtonGroup, Search } from '@carbon/react';
import { FolderAdd, FolderMoveTo, TrashCan } from '@carbon/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { deleteMedia, moveMedia } from '../../api/generated/media/media';
import { ListWithPanel, useListPanelLayout } from '../../app/components/ListWithPanel';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { PageShell } from '../../app/PageShell';
import { useNotify } from '../../app/toasts';
import { useReturnFocus } from '../../app/useReturnFocus';
import { QueryBoundary } from '../website/parts';
import { errorMessage, ROOT_LABEL, useLibrary, useMediaRights, useRefreshMedia, type Library } from './library';
import { FilePanel, FolderPanel } from './panels';
import { FileTiles, FolderPath, FolderTiles, NewFolderDialog } from './parts';
import { UploadButton, useMediaUpload } from './UploadButton';

const TYPES = [
  { id: 'all', text: 'All types' },
  { id: 'image', text: 'Images' },
  { id: 'video', text: 'Videos' },
  { id: 'font', text: 'Fonts' },
  { id: 'unused', text: 'Not used' },
];
// The server moves at most this many files at once.
const MOVE_LIMIT = 200;
const ROOT = 'root';

function MoveDialog({
  ids,
  library,
  pending,
  onClose,
  onMove,
}: {
  ids: readonly string[];
  library: Library;
  pending: boolean;
  onClose: () => void;
  onMove: (to: string | null) => void;
}) {
  useReturnFocus();
  const origins = new Set(library.items.filter((item) => ids.includes(item.id)).map((item) => item.folderId ?? ROOT));
  const from = origins.size === 1 ? [...origins][0] : null;
  const [to, setTo] = useState(from ?? '');
  return (
    <Modal
      open
      size="xs"
      hasScrollingContent={library.folders.length > 8}
      modalHeading={ids.length === 1 ? 'Move file' : `Move ${ids.length} files`}
      primaryButtonText={pending ? 'Moving…' : 'Move'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={pending || to === '' || to === from}
      onRequestClose={onClose}
      onRequestSubmit={() => onMove(to === ROOT ? null : to)}
    >
      <RadioButtonGroup
        name="media-move-to"
        legendText="To folder"
        orientation="vertical"
        valueSelected={to}
        onChange={(value) => setTo(String(value))}
      >
        {[{ id: ROOT, name: ROOT_LABEL }, ...library.places()].map((place) => (
          <RadioButton
            key={place.id}
            data-modal-primary-focus={place.id === (from ?? ROOT) ? true : undefined}
            id={`media-to-${place.id}`}
            value={place.id}
            labelText={place.name}
          />
        ))}
      </RadioButtonGroup>
    </Modal>
  );
}

/** The details of a file where no panel fits beside the list. */
function DetailsDialog({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useReturnFocus();
  return (
    <Modal
      open
      passiveModal
      size="sm"
      modalHeading=""
      aria-label="Details"
      onRequestClose={() => {
        // Leaving a field stores it, also with Escape.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        onClose();
      }}
    >
      {children}
    </Modal>
  );
}

export function MediaPage() {
  const { query, library } = useLibrary();
  const { canManage, canUploadImages, canManageScreens } = useMediaRights();
  const notify = useNotify();
  const refresh = useRefreshMedia();
  const wide = useListPanelLayout();
  const [params, setParams] = useSearchParams();
  const [current, setCurrent] = useState<string | null>(null);
  const [checked, setChecked] = useState<readonly string[]>([]);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [dialog, setDialog] = useState<'folder' | 'move' | 'delete' | null>(null);
  /** The files of the open move or delete dialog. */
  const [targets, setTargets] = useState<readonly string[]>([]);
  const dragged = useRef<string | null>(null);

  // A folder that is gone shows the top level.
  const folder = library.folder(params.get('folder'))?.id ?? null;
  const open = (id: string | null) => {
    setParams(id ? { folder: id } : {});
    setCurrent(null);
    setChecked([]);
    setSearch('');
    setType('all');
  };
  /** Tells that displays change by themselves when one of these folders is on one. */
  const follow = (places: readonly (string | null)[]) =>
    places.some((place) => library.usesOf(place).some((use) => use.kind === 'display'))
      ? { subtitle: 'The displays that show this folder follow by themselves.' }
      : {};
  const originsOf = (ids: readonly string[]) =>
    library.items.filter((item) => ids.includes(item.id)).map((item) => item.folderId);
  const ask = (kind: 'move' | 'delete', ids: readonly string[]) => {
    setTargets(ids);
    setDialog(kind);
  };

  const upload = useMediaUpload(canManageScreens ? 'all' : 'image', (items, place) =>
    notify({
      kind: 'success',
      title: `${items.length === 1 ? items[0].name : `${items.length} files`} uploaded to ${library.label(place)}`,
      ...follow([place]),
    }),
  );
  const move = useMutation({
    mutationFn: async ({ ids, to }: { ids: readonly string[]; to: string | null }) => {
      for (let start = 0; start < ids.length; start += MOVE_LIMIT)
        await moveMedia({ ids: ids.slice(start, start + MOVE_LIMIT), folderId: to });
    },
    onSuccess: (_, { ids, to }) => {
      setChecked([]);
      setDialog(null);
      notify({
        kind: 'success',
        title: `${ids.length === 1 ? 'File' : `${ids.length} files`} moved to ${library.label(to)}`,
        ...follow([...originsOf(ids), to]),
      });
    },
    onError: (error) => notify({ kind: 'error', title: 'Not moved', subtitle: errorMessage(error) }),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: async (ids: readonly string[]) => {
      for (const id of ids) await deleteMedia(id);
    },
    onSuccess: (_, ids) => {
      setChecked([]);
      setCurrent(null);
      setDialog(null);
      notify({
        kind: 'success',
        title: ids.length === 1 ? 'File deleted' : `${ids.length} files deleted`,
        ...follow(originsOf(ids)),
      });
    },
    onSettled: refresh,
  });

  const needle = search.trim().toLowerCase();
  const filtering = needle !== '' || type !== 'all';
  const visible = (filtering ? library.items : library.inside(folder)).filter(
    (item) =>
      item.name.toLowerCase().includes(needle) &&
      (type === 'all' ||
        (type === 'unused' ? item.uses.length === 0 && !library.shownByFolder(item) : item.kind === type)),
  );
  const item = library.items.find((entry) => entry.id === current);
  const selected = library.items.filter((entry) => checked.includes(entry.id));
  // Without what is gone in the meantime.
  const selectedIds = selected.map((entry) => entry.id);
  const filePanel = item && (
    <FilePanel
      key={item.id}
      item={item}
      library={library}
      onMove={() => ask('move', [item.id])}
      onDelete={() => ask('delete', [item.id])}
    />
  );
  const folderPanel = <FolderPanel key={folder} id={folder} library={library} onRemoved={open} />;
  const mayUploadTo = (place: string | null) =>
    canUploadImages && (canManageScreens || library.usesOf(place).length === 0);
  const empty = filtering
    ? 'Nothing found. Try another name or type.'
    : library.items.length === 0
      ? 'No media yet. Upload pictures, videos and fonts for screens, website and announcements.'
      : 'No files directly in this folder yet. Upload some or move them here.';

  return (
    <PageShell
      title="Media"
      width="wide"
      breadcrumbs={[{ label: 'Communication' }]}
      actions={
        <>
          {canManage && (
            <Button kind="tertiary" renderIcon={FolderAdd} onClick={() => setDialog('folder')}>
              New folder
            </Button>
          )}
          {mayUploadTo(folder) && (
            <UploadButton kind={canManageScreens ? 'all' : 'image'} upload={upload} folder={folder} />
          )}
        </>
      }
    >
      <QueryBoundary query={query} label="media">
        <ListWithPanel panelLabel="Details" panel={filePanel ?? folderPanel}>
          <div
            className="md-stack"
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes('Files') && mayUploadTo(folder)) event.preventDefault();
            }}
            onDrop={(event) => {
              if (event.dataTransfer.files.length === 0 || !mayUploadTo(folder)) return;
              event.preventDefault();
              void upload.start([...event.dataTransfer.files], folder);
            }}
          >
            {selected.length > 0 ? (
              <div className="md-batch" role="toolbar" aria-label="Selected files">
                <span>{selected.length} selected</span>
                <Button renderIcon={FolderMoveTo} onClick={() => ask('move', selectedIds)}>
                  Move
                </Button>
                <Button
                  renderIcon={TrashCan}
                  disabled={selected.some((entry) => entry.uses.length > 0)}
                  onClick={() => ask('delete', selectedIds)}
                >
                  Delete
                </Button>
                <Button onClick={() => setChecked([])}>Cancel</Button>
              </div>
            ) : (
              <div className="md-filters">
                <Search
                  id="media-search"
                  size="lg"
                  labelText="Search media"
                  placeholder="Search in all folders"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <Dropdown
                  id="media-type"
                  size="lg"
                  titleText="Show"
                  hideLabel
                  label="All types"
                  items={TYPES}
                  itemToString={(entry) => entry?.text ?? ''}
                  selectedItem={TYPES.find((entry) => entry.id === type)}
                  onChange={({ selectedItem }) => setType(selectedItem?.id ?? 'all')}
                />
              </div>
            )}
            {filtering ? (
              <p className="md-quiet" role="status">
                {visible.length} found in all folders
              </p>
            ) : (
              <>
                <FolderPath library={library} folder={folder} onOpen={open} />
                <FolderTiles
                  library={library}
                  parent={folder}
                  onOpen={open}
                  onDropFiles={
                    canManage
                      ? (to, event) => {
                          const id = dragged.current;
                          dragged.current = null;
                          if (id) move.mutate({ ids: selectedIds.includes(id) ? selectedIds : [id], to });
                          else if (mayUploadTo(to)) void upload.start([...event.dataTransfer.files], to);
                        }
                      : undefined
                  }
                />
              </>
            )}
            {visible.length > 0 ? (
              <FileTiles
                library={library}
                items={visible}
                current={current}
                checked={checked}
                onPick={(entry) => setCurrent(entry.id === current ? null : entry.id)}
                onCheck={
                  canManage
                    ? (id) =>
                        setChecked((before) =>
                          before.includes(id) ? before.filter((entry) => entry !== id) : [...before, id],
                        )
                    : undefined
                }
                onDragItem={
                  canManage
                    ? (id) => {
                        dragged.current = id;
                      }
                    : undefined
                }
              />
            ) : (
              <p className="md-empty">{empty}</p>
            )}
            {!wide && folder && !filtering && folderPanel}
          </div>
        </ListWithPanel>
        {!wide && item && dialog === null && (
          <DetailsDialog onClose={() => setCurrent(null)}>{filePanel}</DetailsDialog>
        )}
      </QueryBoundary>
      {dialog === 'folder' && (
        <NewFolderDialog library={library} parent={folder} onClose={() => setDialog(null)} onCreated={open} />
      )}
      {dialog === 'move' && (
        <MoveDialog
          ids={targets}
          library={library}
          pending={move.isPending}
          onClose={() => setDialog(null)}
          onMove={(to) => move.mutate({ ids: targets, to })}
        />
      )}
      {dialog === 'delete' && (
        <DestructiveActionDialog
          open
          title={targets.length === 1 ? 'Delete file' : `Delete ${targets.length} files`}
          fate="permanent"
          confirmLabel="Delete"
          pending={remove.isPending}
          error={remove.isError ? errorMessage(remove.error) : undefined}
          onConfirm={() => remove.mutate(targets)}
          onClose={() => {
            remove.reset();
            setDialog(null);
          }}
        >
          <p>
            {targets.length === 1
              ? `“${library.items.find((entry) => entry.id === targets[0])?.name ?? 'The file'}” is deleted for good.`
              : 'The selected files are deleted for good.'}
          </p>
        </DestructiveActionDialog>
      )}
    </PageShell>
  );
}
