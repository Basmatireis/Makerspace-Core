import { Button } from '@carbon/react';
import { ArrowLeft } from '@carbon/icons-react';
import { useState } from 'react';
import { useIdleCountdown } from '../../features/kiosk/components/useIdleCountdown';
import { FileList } from './PersonScreen';
import { useProto } from './protoState';
import { QrPlaceholder } from './QrPlaceholder';
import type { Nav } from './screens';

export const maxFiles = 10;
export const maxFileBytes = 100_000_000;

const phoneSamples = ['sketch.png', 'part-v2.stl', 'drawing.dxf', 'label.pdf'];

// The tablet has no free USB port, so files only come from the visitor's phone: the QR code is shown right away and
// files appear below as they arrive.
export function UploadScreen({ nav, personId }: { nav: Nav; personId: string }) {
  const { people, files, addFile } = useProto();
  const [sampleIndex, setSampleIndex] = useState(0);
  useIdleCountdown(nav.home);
  const person = people.find((item) => item.id === personId);
  if (!person) return null;
  const count = (files[personId] ?? []).length;

  function simulatePhone() {
    if (count >= maxFiles) return;
    const name = phoneSamples[sampleIndex % phoneSamples.length] ?? 'file.pdf';
    setSampleIndex(sampleIndex + 1);
    addFile(personId, { name, size: 300_000 + sampleIndex * 1_700_000, source: 'Phone' });
  }

  return (
    <div className="tablet-identify">
      <div className="tablet-identify__header">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={() => nav.go({ kind: 'person', personId })}>
          Back
        </Button>
      </div>
      <h1 className="tablet-identify__title">Upload files · {person.name}</h1>

      <div className="proto-phone">
        <QrPlaceholder />
        <div className="proto-form">
          <ol className="proto-steps">
            <li>Scan the code with your phone&apos;s camera.</li>
            <li>Choose your files. No app or sign-in needed.</li>
            <li>They show up here as they arrive.</li>
          </ol>
          <p className="proto-phone__link">makerspace.example/u/7KQ2-M9</p>
          <p className="cds--form__helper-text">The code is valid for 15 minutes and only for your visit.</p>
          <Button kind="ghost" size="sm" onClick={simulatePhone} disabled={count >= maxFiles}>
            Prototype: simulate upload from phone
          </Button>
        </div>
      </div>

      {count === 0 ? <p className="tablet-home__lead">Waiting for files…</p> : <FileList personId={personId} />}
      <p className="cds--form__helper-text">
        Up to {maxFiles} files, 100 MB each. Files are deleted when you check out. Supervisors can download them while
        you&apos;re here.
      </p>
    </div>
  );
}
