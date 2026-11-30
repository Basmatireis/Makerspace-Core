import { Button, FileUploaderDropContainer, FileUploaderItem, InlineNotification } from '@carbon/react';
import { CheckmarkFilled } from '@carbon/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  getPublicVisitUpload,
  listPublicVisitUploadFiles,
  uploadPublicVisitFile,
} from '../../api/generated/attendance/attendance';
import type { PublicVisitUpload } from '../../api/generated/models';
import { ApiError, apiErrorCode } from '../../api/http-client';
import { formatExtensions, formatFileSize } from '../../app/fileSize';
import { FullPageLoading } from '../../app/PageState';
import { useBranding } from '../branding/branding';
import './phoneUpload.scss';

type Pending = {
  id: string;
  file: File;
  status: 'edit' | 'uploading' | 'complete';
  error?: string;
};

const errorByCode: Record<string, string> = {
  visit_file_too_large: 'This file is larger than allowed.',
  visit_file_type_not_allowed: 'This kind of file is not accepted.',
  visit_file_limit_reached: 'Your visit already holds the most files allowed.',
  upload_link_invalid: 'The link expired. Scan the code at the tablet again.',
  rate_limited: 'Too many uploads. Try again in a few minutes.',
};

function extensionOf(name: string) {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/** Checks a file against the kiosk's limits before sending it; the server checks the same again. */
function problemOf(file: File, info: PublicVisitUpload) {
  if (!info.limits.allowedExtensions.includes(extensionOf(file.name))) return errorByCode.visit_file_type_not_allowed;
  if (file.size > info.limits.maxFileBytes) return errorByCode.visit_file_too_large;
  if (file.size === 0) return 'This file is empty.';
  return undefined;
}

/**
 * What a visitor's phone opens after scanning the tablet's code (`/u/:token`): files for their open visit, no app
 * and no sign-in. The token in the address is the only credential, and the page shows the short name only.
 */
export default function PhoneUploadPage() {
  const { token = '' } = useParams();
  const branding = useBranding();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<Pending[]>([]);
  const [done, setDone] = useState(false);
  const infoKey = ['visit-upload', token] as const;
  const filesKey = ['visit-upload', token, 'files'] as const;
  const info = useQuery({
    queryKey: infoKey,
    queryFn: ({ signal }) => getPublicVisitUpload(token, { signal }),
    retry: false,
  });
  const uploaded = useQuery({
    queryKey: filesKey,
    queryFn: ({ signal }) => listPublicVisitUploadFiles(token, { signal }),
    enabled: info.isSuccess,
    retry: false,
  });

  const busy = pending.some((entry) => entry.status === 'uploading');
  const update = (id: string, change: Partial<Pending>) =>
    setPending((current) => current.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)));

  // Files go one after the other, so each shows its own state and a refusal stops nothing else.
  async function send(entries: Pending[]) {
    for (const entry of entries) {
      update(entry.id, { status: 'uploading' });
      try {
        await uploadPublicVisitFile(token, entry.file, {
          headers: { 'X-File-Name': encodeURIComponent(entry.file.name) },
        });
        setPending((current) => current.filter((item) => item.id !== entry.id));
      } catch (error) {
        update(entry.id, {
          status: 'edit',
          error: errorByCode[apiErrorCode(error) ?? ''] ?? 'The file could not be uploaded.',
        });
      }
      await queryClient.invalidateQueries({ queryKey: filesKey });
    }
    await queryClient.invalidateQueries({ queryKey: infoKey });
  }

  function add(files: File[]) {
    if (!info.data) return;
    const data = info.data;
    const entries = files.map((file): Pending => {
      const problem = problemOf(file, data);
      return { id: `${file.name}-${file.size}-${Math.random()}`, file, status: 'edit', error: problem };
    });
    setPending((current) => [...current, ...entries]);
    void send(entries.filter((entry) => !entry.error));
  }

  if (info.isPending) return <FullPageLoading label="Loading upload" />;

  const header = <header className="phone-upload__header">{branding.identity.displayName}</header>;
  if (info.isError) {
    const expired = info.error instanceof ApiError && info.error.status === 404;
    return (
      <div className="phone-upload">
        {header}
        <main className="phone-upload__body">
          <h1 className="phone-upload__title">{expired ? 'Link no longer valid' : 'Upload unavailable'}</h1>
          <p>
            {expired
              ? 'This link expired or your visit has ended. Tap your name at the tablet and scan the new code.'
              : 'The page could not be loaded. Check the connection and try again.'}
          </p>
        </main>
      </div>
    );
  }

  const data = info.data;
  const files = uploaded.data?.items ?? [];
  const limits = `Up to ${data.limits.maxFiles} files, ${formatFileSize(data.limits.maxFileBytes)} each. Accepted: ${formatExtensions(data.limits.allowedExtensions)}.`;

  return (
    <div className="phone-upload">
      {header}
      <main className="phone-upload__body">
        {done ? (
          <div className="phone-upload__done">
            <CheckmarkFilled size={48} aria-hidden="true" />
            <h1 className="phone-upload__title">All set</h1>
            <p>Your files are on the tablet. You can close this page.</p>
          </div>
        ) : (
          <>
            <h1 className="phone-upload__title">Upload files for {data.displayName}</h1>
            <FileUploaderDropContainer
              labelText="Tap to choose files"
              accept={data.limits.allowedExtensions.map((extension) => `.${extension}`)}
              multiple
              name="visit-files"
              disabled={data.fileCount >= data.limits.maxFiles}
              onAddFiles={(_, { addedFiles }) => add(addedFiles)}
            />
            <p className="phone-upload__note">{limits}</p>
            {pending.map((entry) => (
              <FileUploaderItem
                key={entry.id}
                name={entry.file.name}
                status={entry.status}
                invalid={Boolean(entry.error)}
                errorSubject={entry.error}
                errorBody=""
                size="lg"
                iconDescription={entry.status === 'uploading' ? 'Uploading' : 'Remove from the list'}
                onDelete={() => setPending((current) => current.filter((item) => item.id !== entry.id))}
              />
            ))}
            {files.map((file) => (
              <FileUploaderItem
                key={file.id}
                name={`${file.fileName} · ${formatFileSize(file.sizeBytes)}`}
                status="complete"
                size="lg"
                iconDescription="Uploaded"
              />
            ))}
            {data.fileCount >= data.limits.maxFiles && (
              <InlineNotification
                kind="info"
                lowContrast
                hideCloseButton
                title="No more files"
                subtitle="Your visit holds the most files allowed. Remove one at the tablet to send another."
              />
            )}
            <Button disabled={files.length === 0 || busy} onClick={() => setDone(true)}>
              Done
            </Button>
          </>
        )}
      </main>
    </div>
  );
}
