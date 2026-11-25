import { Button, IconButton } from '@carbon/react';
import { ArrowLeft, DocumentBlank, Logout, TrashCan, Upload } from '@carbon/icons-react';
import { initials } from '../../features/kiosk/components/format';
import { useIdleCountdown } from '../../features/kiosk/components/useIdleCountdown';
import { formatSize } from './format';
import { useProto } from './protoState';
import type { Nav } from './screens';

export function FileList({ personId }: { personId: string }) {
  const { files, removeFile } = useProto();
  const list = files[personId] ?? [];
  if (list.length === 0) return null;
  return (
    <ul className="proto-files" aria-label="Uploaded files">
      {list.map((file) => (
        <li key={file.id} className="proto-files__item">
          <DocumentBlank size={20} />
          <span className="proto-files__name">{file.name}</span>
          <span className="proto-files__meta">
            {formatSize(file.size)} · {file.at} · {file.source}
          </span>
          <IconButton
            kind="ghost"
            size="lg"
            label={`Remove ${file.name}`}
            onClick={() => removeFile(personId, file.id)}
          >
            <TrashCan />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}

export function PersonScreen({ nav, personId }: { nav: Nav; personId: string }) {
  const { people, tapCheckOut, checkOut } = useProto();
  useIdleCountdown(nav.home);
  const person = people.find((item) => item.id === personId);
  if (!person) return null;

  return (
    <div className="tablet-identify">
      <div className="tablet-identify__header">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={nav.home}>
          Back
        </Button>
      </div>
      <div className="proto-person">
        <span className="proto-person__avatar" aria-hidden="true">
          {initials(person.name)}
        </span>
        <div>
          <h1 className="tablet-identify__title">{person.name}</h1>
          <p className="tablet-home__lead">Here since {person.since}</p>
        </div>
      </div>
      <div className="proto-person__actions">
        {tapCheckOut && (
          <Button
            className="tablet-action proto-person__action"
            size="2xl"
            renderIcon={Logout}
            onClick={() => {
              checkOut(personId);
              nav.go({
                kind: 'done',
                title: `Goodbye, ${person.name.split(' ')[0]}`,
                text: 'You are checked out. Your uploaded files were deleted.',
                primary: { label: 'Done', screen: { kind: 'home' } },
              });
            }}
          >
            Check out
          </Button>
        )}
        <Button
          className="tablet-action proto-person__action"
          kind="secondary"
          size="2xl"
          renderIcon={Upload}
          onClick={() => nav.go({ kind: 'upload', personId })}
        >
          Upload files
        </Button>
      </div>
      <FileList personId={personId} />
      <p className="cds--form__helper-text">
        Files are deleted when you check out. Supervisors can download them while you&apos;re here.
      </p>
    </div>
  );
}
