import { Button, FileUploaderDropContainer, FileUploaderItem, InlineNotification } from '@carbon/react';
import { CheckmarkFilled } from '@carbon/icons-react';
import { useState } from 'react';
import { acceptedFileTypes } from './mockData';
import { useProto } from './protoState';
import { maxFileBytes, maxFiles } from './UploadScreen';

// What the visitor sees after scanning the tablet's QR code. Uploads go to Lena G.'s visit in the shared mock state.
const visitorId = 'p1';

export function PhoneUpload() {
  const { files, addFile, removeFile } = useProto();
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const list = files[visitorId] ?? [];

  function onAdd(added: File[]) {
    setError('');
    const accepted = added.filter((file) => file.size <= maxFileBytes).slice(0, Math.max(maxFiles - list.length, 0));
    if (accepted.length < added.length) setError(`Up to ${maxFiles} files, 100 MB each.`);
    for (const file of accepted) addFile(visitorId, { name: file.name, size: file.size, source: 'Phone' });
  }

  return (
    <div className="proto-phone-page">
      <header className="proto-phone-page__header">Makerspace Graz</header>
      <main className="proto-phone-page__body">
        {done ? (
          <div className="proto-phone-page__done">
            <CheckmarkFilled size={48} />
            <h1>All set</h1>
            <p>Your files are on the tablet. You can close this page.</p>
          </div>
        ) : (
          <>
            <h1 className="proto-phone-page__title">Upload files for Lena G.</h1>
            <FileUploaderDropContainer
              labelText="Tap to choose files"
              accept={acceptedFileTypes}
              multiple
              name="phone-files"
              onAddFiles={(_event: unknown, { addedFiles }: { addedFiles: File[] }) => onAdd(addedFiles)}
            />
            {error && (
              <InlineNotification kind="error" lowContrast hideCloseButton title="Not added" subtitle={error} />
            )}
            {list.map((file) => (
              <FileUploaderItem
                key={file.id}
                name={file.name}
                status="complete"
                size="lg"
                onDelete={() => removeFile(visitorId, file.id)}
              />
            ))}
            <p className="cds--form__helper-text">Up to {maxFiles} files, 100 MB each.</p>
            <Button disabled={list.length === 0} onClick={() => setDone(true)}>
              Done
            </Button>
          </>
        )}
      </main>
    </div>
  );
}
