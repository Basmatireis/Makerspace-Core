import './media.scss';
import { useState, type DragEvent, type MouseEvent } from 'react';
import { Breadcrumb, BreadcrumbItem, Checkbox, Modal, TextInput } from '@carbon/react';
import { Folder as FolderIcon, PresentationFile, VideoFilled } from '@carbon/icons-react';
import { useMutation } from '@tanstack/react-query';
import { createMediaFolder } from '../../api/generated/media/media';
import type { MediaItem } from '../../api/generated/models';
import { useReturnFocus } from '../../app/useReturnFocus';
import { FontSample } from './FontSample';
import { countOf, errorMessage, factsOf, mediaContentUrl, ROOT_LABEL, useRefreshMedia, type Library } from './library';

export function Thumb({ item }: { item: MediaItem }) {
  if (item.kind === 'image')
    return (
      <img className="md-thumb" src={mediaContentUrl(item.id, item.sha256)} alt="" loading="lazy" draggable={false} />
    );
  return (
    <span className="md-thumb md-thumb--icon" aria-hidden="true">
      {item.kind === 'font' ? <FontSample asset={item} text="Aa" className="md-font" /> : <VideoFilled size={32} />}
    </span>
  );
}

/** Where the open folder is; every step opens its folder. */
export function FolderPath({
  library,
  folder,
  onOpen,
}: {
  library: Library;
  folder: string | null;
  onOpen: (id: string | null) => void;
}) {
  const steps = [{ id: null as string | null, name: ROOT_LABEL }, ...library.path(folder)];
  return (
    <Breadcrumb noTrailingSlash aria-label="Folder">
      {steps.map((step, index) => (
        <BreadcrumbItem
          key={step.id ?? 'root'}
          href="#"
          isCurrentPage={index === steps.length - 1}
          onClick={(event: MouseEvent) => {
            event.preventDefault();
            onOpen(step.id);
          }}
        >
          {step.name}
        </BreadcrumbItem>
      ))}
    </Breadcrumb>
  );
}

/** The folders inside one. With `onDropFiles`, files can be dropped on them. */
export function FolderTiles({
  library,
  parent,
  onOpen,
  onDropFiles,
}: {
  library: Library;
  parent: string | null;
  onOpen: (id: string) => void;
  onDropFiles?: (id: string, event: DragEvent) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  const folders = library.children(parent);
  if (folders.length === 0) return null;
  const drop = (id: string) =>
    onDropFiles && {
      onDragOver: (event: DragEvent) => {
        event.preventDefault();
        setOver(id);
      },
      onDragLeave: () => setOver(null),
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(null);
        onDropFiles(id, event);
      },
    };
  return (
    <ul className="md-folders" aria-label="Folders">
      {folders.map((folder) => {
        const subfolders = library.children(folder.id).length;
        return (
          <li key={folder.id}>
            <button
              type="button"
              className={over === folder.id ? 'md-folder md-folder--over' : 'md-folder'}
              onClick={() => onOpen(folder.id)}
              {...drop(folder.id)}
            >
              <FolderIcon size={24} />
              <span>
                <strong>{folder.name}</strong>
                <small>
                  {countOf(library.inside(folder.id).length, 'file')}
                  {subfolders > 0 && `, ${countOf(subfolders, 'folder')}`}
                </small>
              </span>
              {folder.uses.length > 0 && <PresentationFile size={20} aria-label="Shown as a slideshow" />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Files as tiles. A click picks one; with `onCheck` several can be selected. */
export function FileTiles({
  library,
  items,
  current,
  checked,
  onPick,
  onCheck,
  onDragItem,
}: {
  library: Library;
  items: readonly MediaItem[];
  current?: string | null;
  checked: readonly string[];
  onPick: (item: MediaItem) => void;
  onCheck?: (id: string) => void;
  onDragItem?: (id: string | null) => void;
}) {
  const mixed = new Set(items.map((item) => item.folderId)).size > 1;
  return (
    <ul className="md-files" aria-label="Files">
      {items.map((item) => {
        const isChecked = checked.includes(item.id);
        const marked = `${current === item.id ? ' md-file--current' : ''}${isChecked ? ' md-file--checked' : ''}`;
        return (
          <li key={item.id} className={`md-file${marked}`}>
            <button
              type="button"
              className="md-file__open"
              draggable={Boolean(onDragItem)}
              onDragStart={() => onDragItem?.(item.id)}
              onDragEnd={() => onDragItem?.(null)}
              onClick={() => onPick(item)}
              aria-pressed={current === undefined ? isChecked : current === item.id}
            >
              <Thumb item={item} />
              <span className="md-file__text">
                <strong title={item.name}>{item.name}</strong>
                <small>{mixed ? library.label(item.folderId) : factsOf(item)}</small>
              </span>
            </button>
            {onCheck && (
              <span className="md-file__check">
                <Checkbox
                  id={`check-${item.id}`}
                  labelText={`Select ${item.name}`}
                  hideLabel
                  checked={isChecked}
                  onChange={() => onCheck(item.id)}
                />
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function NewFolderDialog({
  library,
  parent,
  onClose,
  onCreated,
}: {
  library: Library;
  parent: string | null;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  useReturnFocus();
  const refresh = useRefreshMedia();
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: () => createMediaFolder({ name: name.trim(), parentId: parent }),
    onSuccess: async (folder) => {
      await refresh();
      onCreated(folder.id);
      onClose();
    },
  });
  const taken = library.children(parent).some((folder) => folder.name.toLowerCase() === name.trim().toLowerCase());
  const problem = taken ? 'A folder here already has this name' : create.isError ? errorMessage(create.error) : null;
  return (
    <Modal
      open
      size="xs"
      modalHeading="New folder"
      primaryButtonText={create.isPending ? 'Creating…' : 'Create'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={!name.trim() || taken || create.isPending}
      onRequestClose={onClose}
      onRequestSubmit={() => create.mutate()}
    >
      <TextInput
        id="media-folder-name"
        data-modal-primary-focus
        labelText="Name"
        helperText={`In ${library.label(parent)}`}
        maxLength={100}
        value={name}
        invalid={problem !== null}
        invalidText={problem}
        onChange={(event) => {
          create.reset();
          setName(event.target.value);
        }}
      />
    </Modal>
  );
}
