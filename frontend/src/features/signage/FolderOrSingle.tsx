import { useState, type ReactNode } from 'react';
import { Dropdown, RadioButton, RadioButtonGroup } from '@carbon/react';
import { useLibrary } from '../media/library';
import { Thumb } from '../media/parts';

// The most a folder shows; the server leaves out the rest.
const MAX_FOLDER_PICTURES = 100;

/** Where a widget takes its pictures from: a folder, which it follows by itself, or single ones, chosen in `children`. */
export function FolderOrSingle({
  id,
  legend,
  folderId,
  hasSingle,
  note,
  onFolder,
  onSingle,
  children,
}: {
  id: string;
  legend: string;
  folderId: string | undefined;
  /** Whether single pictures are chosen. */
  hasSingle: boolean;
  /** What else to know about pictures of a folder. */
  note?: string;
  onFolder: (folderId: string) => void;
  /** Starts over without a folder and without pictures. */
  onSingle: () => void;
  children: ReactNode;
}) {
  const { query, library } = useLibrary();
  // Choosing "a folder" shows the folder list before one is chosen; the widget changes with the choice.
  const [wantsFolder, setWantsFolder] = useState(Boolean(folderId));
  const fromFolder = Boolean(folderId) || (wantsFolder && !hasSingle);
  const places = library.places();
  const folder = places.find((place) => place.id === folderId) ?? null;
  const pictures = folderId ? library.inside(folderId).filter((item) => item.kind === 'image') : [];

  return (
    <>
      <RadioButtonGroup
        name={`${id}-from`}
        legendText={legend}
        orientation="vertical"
        valueSelected={fromFolder ? 'folder' : 'single'}
        onChange={(value) => {
          setWantsFolder(value === 'folder');
          if (value === 'single' ? folderId : hasSingle) onSingle();
        }}
      >
        <RadioButton id={`${id}-folder`} value="folder" labelText="From a folder" />
        <RadioButton id={`${id}-single`} value="single" labelText="Single pictures" />
      </RadioButtonGroup>
      {fromFolder ? (
        <>
          <Dropdown
            id={`${id}-folder-id`}
            titleText="Folder"
            label={query.isPending ? 'Loading Media…' : 'Choose a folder'}
            items={places}
            itemToString={(place) => place?.name ?? ''}
            // Null keeps the Dropdown controlled when nothing is chosen; its typings only allow undefined.
            selectedItem={folder as { id: string; name: string }}
            helperText={query.isSuccess && places.length === 0 ? 'Create a folder under Media first.' : undefined}
            invalid={Boolean(folderId) && query.isSuccess && !folder}
            invalidText="This folder no longer exists. Choose another."
            onChange={({ selectedItem }) => selectedItem && onFolder(selectedItem.id)}
          />
          {pictures.length > 0 && (
            <ul className="md-strip" aria-label="Pictures of the folder">
              {pictures.slice(0, MAX_FOLDER_PICTURES).map((item) => (
                <li key={item.id} title={item.name}>
                  <Thumb item={item} />
                </li>
              ))}
            </ul>
          )}
          {folder && (
            <p className="sg-secondary">
              {pictures.length === 0
                ? 'No pictures in this folder yet. '
                : pictures.length > MAX_FOLDER_PICTURES
                  ? `The first ${MAX_FOLDER_PICTURES} of ${pictures.length} pictures by name. `
                  : 'All pictures of this folder by name. '}
              {note && `${note} `}
              When they change under Media, the displays follow by themselves, without publishing again.
            </p>
          )}
        </>
      ) : (
        children
      )}
    </>
  );
}
