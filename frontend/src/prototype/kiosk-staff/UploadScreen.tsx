import { Button, ClickableTile, FileUploaderDropContainer, FileUploaderItem, InlineNotification } from '@carbon/react';
import { ArrowLeft, QrCode, Usb } from '@carbon/icons-react';
import { useState } from 'react';
import { useIdleCountdown } from '../../features/kiosk/components/useIdleCountdown';
import { acceptedFileTypes } from './mockData';
import { FileList } from './PersonScreen';
import { useProto } from './protoState';
import { QrPlaceholder } from './QrPlaceholder';
import type { Nav } from './screens';

export const maxFiles = 10;
export const maxFileBytes = 100_000_000;

interface Pending {
  key: string;
  name: string;
  size: number;
  status: 'uploading' | 'complete';
}

const phoneSamples = ['sketch.png', 'part-v2.stl', 'drawing.dxf', 'label.pdf'];

export function UploadScreen({ nav, personId }: { nav: Nav; personId: string }) {
  const { people, files, tabletUpload, addFile } = useProto();
  const [way, setWay] = useState<'choose' | 'usb' | 'phone'>('choose');
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState('');
  const [sampleIndex, setSampleIndex] = useState(0);
  useIdleCountdown(nav.home);
  const person = people.find((item) => item.id === personId);
  if (!person) return null;
  const count = (files[personId] ?? []).length;

  function onAdd(added: File[]) {
    setError('');
    const room = maxFiles - count - pending.length;
    const tooBig = added.filter((file) => file.size > maxFileBytes);
    const accepted = added.filter((file) => file.size <= maxFileBytes).slice(0, Math.max(room, 0));
    if (tooBig.length > 0) setError(`${tooBig.map((f) => f.name).join(', ')} is larger than 100 MB.`);
    else if (accepted.length < added.length) setError(`Up to ${maxFiles} files per visit.`);
    for (const file of accepted) {
      const key = `${file.name}-${Date.now()}-${Math.random()}`;
      setPending((current) => [...current, { key, name: file.name, size: file.size, status: 'uploading' }]);
      // Mock upload: completes after a short delay and then lands in the shared file list.
      window.setTimeout(() => {
        addFile(personId, { name: file.name, size: file.size, source: 'USB stick' });
        setPending((current) => current.filter((item) => item.key !== key));
      }, 1400);
    }
  }

  function simulatePhone() {
    const name = phoneSamples[sampleIndex % phoneSamples.length] ?? 'file.pdf';
    setSampleIndex(sampleIndex + 1);
    addFile(personId, { name, size: 300_000 + sampleIndex * 1_700_000, source: 'Phone' });
  }

  return (
    <div className="tablet-identify">
      <div className="tablet-identify__header">
        <Button
          kind="ghost"
          size="lg"
          renderIcon={ArrowLeft}
          onClick={() => (way === 'choose' ? nav.go({ kind: 'person', personId }) : setWay('choose'))}
        >
          Back
        </Button>
      </div>
      <h1 className="tablet-identify__title">Upload files · {person.name}</h1>

      {way === 'choose' && (
        <div className="proto-ways">
          <ClickableTile
            className="proto-way"
            disabled={!tabletUpload}
            onClick={() => setWay('usb')}
            aria-label="From a USB stick"
          >
            <Usb size={32} />
            <span className="proto-menu__title">From a USB stick</span>
            <span className="proto-menu__text">
              {tabletUpload ? 'Plug it into the tablet' : 'This tablet has no file upload. Use your phone.'}
            </span>
          </ClickableTile>
          <ClickableTile className="proto-way" onClick={() => setWay('phone')} aria-label="From your phone">
            <QrCode size={32} />
            <span className="proto-menu__title">From your phone</span>
            <span className="proto-menu__text">Scan a code, no app needed</span>
          </ClickableTile>
        </div>
      )}

      {way === 'usb' && (
        <div className="proto-form">
          <FileUploaderDropContainer
            labelText="Drag files here or tap to choose"
            accept={acceptedFileTypes}
            multiple
            name="usb-files"
            onAddFiles={(_event: unknown, { addedFiles }: { addedFiles: File[] }) => onAdd(addedFiles)}
          />
          {pending.map((item) => (
            <FileUploaderItem
              key={item.key}
              name={item.name}
              status={item.status}
              size="lg"
              onDelete={() => setPending((current) => current.filter((p) => p.key !== item.key))}
            />
          ))}
        </div>
      )}

      {way === 'phone' && (
        <div className="proto-phone">
          <QrPlaceholder />
          <div className="proto-form">
            <p className="proto-phone__link">makerspace.example/u/7KQ2-M9</p>
            <p className="tablet-home__lead">Valid for 15 minutes. Files appear here as they arrive.</p>
            <Button kind="tertiary" size="lg" onClick={simulatePhone}>
              Simulate upload from phone
            </Button>
          </div>
        </div>
      )}

      {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not added" subtitle={error} />}
      <FileList personId={personId} />
      <p className="cds--form__helper-text">
        Up to {maxFiles} files, 100 MB each. Files are deleted when you check out. Supervisors can download them while
        you&apos;re here.
      </p>
    </div>
  );
}
