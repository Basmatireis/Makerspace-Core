import { Button, IconButton, InlineLoading, InlineNotification } from '@carbon/react';
import { ArrowLeft, DocumentBlank, TrashCan } from '@carbon/icons-react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import {
  createTerminalVisitUploadLink,
  deleteTerminalVisitFile,
  listTerminalVisitFiles,
} from '../../../api/generated/attendance/attendance';
import type { PublicPresence, VisitUploadLimits } from '../../../api/generated/models';
import { formatExtensions, formatFileSize } from '../../../app/fileSize';
import { formatTime } from '../components/format';
import { IdleNotice } from '../components/IdleNotice';
import { useIdleCountdown } from '../components/useIdleCountdown';
import './upload.scss';

const QrCode = lazy(() => import('../../auth/mfa/QrCode'));

/** Files arrive from the phone while the screen is open, so the list asks again every few seconds. */
const filesPollMs = 3_000;
/** A link lives 15 minutes; a fresh one replaces it before it runs out, so the code on screen always works. */
const linkRenewMs = 14 * 60_000;
/** Scanning and choosing files on the phone takes longer than the tablet's usual idle time. */
const minimumIdleSeconds = 180;
/** The most codes one screen keeps (the API's limit); 20 renewals cover far more than any idle timeout. */
const maxScreenLinks = 20;

const visitFilesKey = (visitId: string) => ['kiosk', 'visit-files', visitId] as const;

/**
 * The files that arrived through the codes this screen showed. The screen holds their link IDs in memory only, so a
 * later tap on the same name starts with an empty list: nobody at the tablet sees another person's earlier files.
 */
function useVisitFiles(visitId: string, linkIds: string[]) {
  return useQuery({
    queryKey: [...visitFilesKey(visitId), linkIds],
    queryFn: ({ signal }) => listTerminalVisitFiles(visitId, { linkId: linkIds }, { signal }),
    enabled: linkIds.length > 0,
    placeholderData: keepPreviousData,
    refetchInterval: filesPollMs,
  });
}

function limitsText(limits: VisitUploadLimits) {
  return `Up to ${limits.maxFiles} files, ${formatFileSize(limits.maxFileBytes)} each.`;
}

/** The files that arrived through this screen's codes, each removable. The tablet never opens a file. */
function VisitFiles({ visitId, linkIds }: { visitId: string; linkIds: string[] }) {
  const queryClient = useQueryClient();
  const files = useVisitFiles(visitId, linkIds);
  const remove = useMutation({
    mutationFn: (fileId: string) => deleteTerminalVisitFile(visitId, fileId, { linkId: linkIds }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: visitFilesKey(visitId) }),
  });
  const items = files.data?.items ?? [];
  return (
    <>
      {items.length > 0 && (
        <ul className="tablet-files" aria-label="Uploaded files">
          {items.map((file) => (
            <li key={file.id} className="tablet-files__item">
              <DocumentBlank size={20} aria-hidden="true" />
              <span className="tablet-files__name">{file.fileName}</span>
              <span className="tablet-files__meta">
                {formatFileSize(file.sizeBytes)} · {formatTime(file.uploadedAt)} · Phone
              </span>
              <IconButton
                kind="ghost"
                size="lg"
                label={`Remove ${file.fileName}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(file.id)}
              >
                <TrashCan />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {remove.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="File not removed"
          subtitle={remove.error.message}
        />
      )}
    </>
  );
}

/**
 * Upload files at the tablet: the QR code is shown right away, the person's phone sends the files, and they appear
 * below as they arrive. There is no file picker or USB on the tablet.
 */
export default function UploadScreen({
  visit,
  resetSeconds = 60,
  onBack,
  onTimeout = onBack,
}: {
  visit: PublicPresence;
  resetSeconds?: number;
  onBack: () => void;
  /** Where the tablet goes when nobody uses it; Back unless given. */
  onTimeout?: () => void;
}) {
  // The IDs of the codes shown on this screen, so a renewed code keeps listing what arrived through the earlier ones.
  const [linkIds, setLinkIds] = useState<string[]>([]);
  // Creating a link has no other effect than a new code, so it is fetched like data and renewed before it expires.
  const link = useQuery({
    queryKey: ['kiosk', 'upload-link', visit.visitId],
    queryFn: async () => {
      const created = await createTerminalVisitUploadLink(visit.visitId);
      setLinkIds((previous) =>
        previous.includes(created.id) ? previous : [...previous, created.id].slice(-maxScreenLinks),
      );
      return created;
    },
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: linkRenewMs,
  });
  const files = useVisitFiles(visit.visitId, linkIds);
  const limits = files.data?.limits ?? link.data?.limits;
  const count = files.data?.items.length ?? 0;
  // A file arriving from the phone shows the person is still busy, so it starts the countdown over.
  const idleLeft = useIdleCountdown(onTimeout, Math.max(resetSeconds, minimumIdleSeconds), count);

  return (
    <div className="tablet-identify">
      <div className="tablet-identify__header">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={onBack}>
          Back
        </Button>
      </div>
      <h1 className="tablet-identify__title">Upload files · {visit.displayName}</h1>

      {link.isError ? (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="No upload code"
          subtitle="The tablet could not create an upload code. Go back and try again."
        />
      ) : (
        <div className="tablet-upload">
          <div className="tablet-upload__qr">
            {link.data ? (
              <Suspense fallback={<InlineLoading description="Loading code" />}>
                <QrCode value={link.data.url} label="QR code for uploading files from your phone" size={224} />
              </Suspense>
            ) : (
              <InlineLoading description="Creating code" />
            )}
          </div>
          <div>
            <ol className="tablet-upload__steps">
              <li>Scan the code with your phone&apos;s camera.</li>
              <li>Choose your files. No app or sign-in needed.</li>
              <li>They show up here as they arrive.</li>
            </ol>
            {link.data && <p className="tablet-upload__link">{link.data.url.replace(/^https?:\/\//, '')}</p>}
            <p className="tablet-upload__note">The code is valid for 15 minutes and only for your visit.</p>
          </div>
        </div>
      )}

      {count === 0 && <p className="tablet-home__lead">Waiting for files…</p>}
      {linkIds.length > 0 && <VisitFiles visitId={visit.visitId} linkIds={linkIds} />}
      {limits && (
        <p className="tablet-upload__note">
          {limitsText(limits)} Accepted: {formatExtensions(limits.allowedExtensions)}. Files are deleted when you check
          out. Supervisors can download them while you&apos;re here.
        </p>
      )}
      <IdleNotice left={idleLeft}>The code stops working when you leave this screen.</IdleNotice>
    </div>
  );
}
