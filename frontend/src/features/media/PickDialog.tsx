import { useState } from 'react';
import { Modal, Search } from '@carbon/react';
import type { MediaItem } from '../../api/generated/models';
import { useReturnFocus } from '../../app/useReturnFocus';
import { QueryBoundary } from '../signage/components';
import { useLibrary, useMediaRights, type Library } from './library';
import { FileTiles, FolderPath, FolderTiles } from './parts';
import { UploadButton, useMediaUpload } from './UploadButton';

const NOUN = { image: ['picture', 'pictures'], video: ['video', 'videos'] } as const;

type Props = {
  title: string;
  kind?: 'image' | 'video';
  multiple?: boolean;
  /** The most that can be chosen. */
  max?: number;
  chosen: readonly string[];
  onDone: (ids: string[]) => void;
  onClose: () => void;
};

/** The one dialog with which every part of the app picks from Media: folders, thumbnails and an upload. */
export function PickDialog(props: Props) {
  const { query, library } = useLibrary();
  // The body starts in the folder of what is chosen, so it waits for the library.
  if (query.data) return <Picker {...props} library={library} />;
  return (
    <Modal open passiveModal size="lg" modalHeading={props.title} onRequestClose={props.onClose}>
      <QueryBoundary query={query} label="media">
        {null}
      </QueryBoundary>
    </Modal>
  );
}

function Picker({
  title,
  kind = 'image',
  multiple = false,
  max = 1,
  chosen,
  onDone,
  onClose,
  library,
}: Props & { library: Library }) {
  useReturnFocus();
  const rights = useMediaRights();
  const [folder, setFolder] = useState(() => library.items.find((item) => item.id === chosen[0])?.folderId ?? null);
  const [picked, setPicked] = useState<readonly string[]>(chosen);
  const [search, setSearch] = useState('');
  const [one, many] = NOUN[kind];
  const pick = (items: readonly MediaItem[]) => {
    const ids = items.map((item) => item.id);
    setPicked((current) => (multiple ? [...new Set([...current, ...ids])] : ids.slice(0, 1)));
  };
  const upload = useMediaUpload(kind, pick);
  const needle = search.trim().toLowerCase();
  const items = (needle ? library.items : library.inside(folder)).filter(
    (item) => item.kind === kind && item.name.toLowerCase().includes(needle),
  );
  const tooMany = multiple && picked.length > max;
  const mayUpload =
    (kind === 'image' ? rights.canUploadImages : rights.canManageScreens) &&
    (rights.canManageScreens || library.usesOf(folder).length === 0);
  return (
    <Modal
      open
      size="lg"
      hasScrollingContent
      modalHeading={title}
      primaryButtonText={multiple ? `Use ${picked.length} ${picked.length === 1 ? one : many}` : `Use ${one}`}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={(picked.length === 0 && !multiple) || tooMany || upload.progress !== null}
      onRequestClose={onClose}
      onRequestSubmit={() => {
        onDone([...picked]);
        onClose();
      }}
    >
      <div className="md-stack">
        <Search
          id="media-pick-search"
          data-modal-primary-focus
          size="lg"
          labelText="Search media"
          placeholder="Search in all folders"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {!needle && (
          <>
            <div className="md-bar">
              <FolderPath library={library} folder={folder} onOpen={setFolder} />
              {mayUpload && <UploadButton kind={kind} tertiary label="Upload here" upload={upload} folder={folder} />}
            </div>
            <FolderTiles library={library} parent={folder} onOpen={setFolder} />
          </>
        )}
        {tooMany && (
          <p className="md-error" role="alert">
            At most {max} {many} can be used.
          </p>
        )}
        {items.length > 0 ? (
          <FileTiles
            library={library}
            items={items}
            checked={picked}
            onPick={(item) =>
              multiple && picked.includes(item.id) ? setPicked(picked.filter((id) => id !== item.id)) : pick([item])
            }
          />
        ) : (
          <p className="md-quiet">{needle ? `No ${many} found.` : `No ${many} directly in this folder.`}</p>
        )}
      </div>
    </Modal>
  );
}
