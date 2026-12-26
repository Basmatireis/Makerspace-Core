import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { InlineNotification, Link, Modal, Stack, TextArea } from '@carbon/react';
import { DocumentPdf, Upload } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PdfPages } from '../../app/pdf/PdfPages';
import { ACCEPTED_FILES, previewKind, withFileType } from './financeModel';
import { workingGroupKeys } from './queries';
import { taskErrorText, useWgMutation } from './useWgMutation';

export function Shell({
  heading,
  label,
  primary,
  pending,
  pendingText = 'Saving…',
  error,
  size = 'sm',
  danger = false,
  onClose,
  onSubmit,
  children,
}: {
  heading: string;
  /** Small text above the title: the working group the dialog is about. */
  label?: string;
  primary: string;
  pending: boolean;
  pendingText?: string;
  error?: string;
  size?: 'sm' | 'md' | 'lg';
  danger?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      open
      size={size}
      danger={danger}
      // A node, not a string: Carbon then names the dialog by `aria-label` (its heading) instead of by the label.
      modalLabel={label ? <>{label}</> : undefined}
      aria-label={heading}
      modalHeading={heading}
      primaryButtonText={pending ? pendingText : primary}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={pending}
      preventCloseOnClickOutside
      shouldSubmitOnEnter={false}
      onRequestClose={() => {
        if (!pending) onClose();
      }}
      onRequestSubmit={onSubmit}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <Stack gap={6}>
          {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={error} />}
          {children}
        </Stack>
      </form>
    </Modal>
  );
}

/** A dialog that asks for one text: why it is declined, sent back or stopped. */
export function ReasonDialog({
  heading,
  label,
  fieldLabel,
  primary,
  hint,
  danger,
  required = true,
  save,
  onClose,
}: {
  heading: string;
  label: string;
  fieldLabel: string;
  primary: string;
  hint?: string;
  danger?: boolean;
  required?: boolean;
  save: (reason: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const run = useWgMutation(() => save(reason.trim()));
  const missing = required && reason.trim() === '';
  return (
    <Shell
      heading={heading}
      label={label}
      primary={primary}
      danger={danger}
      pending={run.isPending}
      error={run.isError ? taskErrorText(run.error, 'It could not be saved. Reload and try again.') : undefined}
      onClose={onClose}
      onSubmit={() => {
        setTouched(true);
        if (!missing) run.mutate(undefined, { onSuccess: onClose });
      }}
    >
      <TextArea
        id="wg-reason"
        labelText={fieldLabel}
        rows={3}
        maxCount={500}
        enableCounter={false}
        value={reason}
        invalid={touched && missing}
        invalidText="Write a reason."
        onChange={(event) => setReason(event.target.value)}
      />
      {hint && <p className="wg-helper">{hint}</p>}
    </Shell>
  );
}

/** Choosing one file, by click or by dropping it here. */
export function FilePick({
  label,
  hint,
  file,
  current,
  accept = ACCEPTED_FILES,
  invalidText,
  onPick,
}: {
  label: string;
  hint?: string;
  file: File | null;
  /** The name of the file that is there already. */
  current?: string;
  accept?: string;
  invalidText?: string;
  onPick: (file: File) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const name = file?.name ?? current;
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    const dropped = event.dataTransfer.files[0];
    if (dropped) onPick(dropped);
  };
  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <p id={`${id}-label`} className="wg-picklabel">
        {label}
      </p>
      <input
        ref={input}
        type="file"
        className="wg-visually-hidden"
        tabIndex={-1}
        accept={accept}
        aria-label={label}
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          event.target.value = '';
          if (chosen) onPick(chosen);
        }}
      />
      <button
        type="button"
        className={`wg-drop${over ? ' is-over' : ''}${invalidText ? ' is-invalid' : ''}`}
        aria-describedby={`${id}-label ${id}-hint`}
        onClick={() => input.current?.click()}
      >
        {name ? <DocumentPdf size={20} /> : <Upload size={20} />}
        <span>{name ?? 'Drop the file here or choose it'}</span>
        {name && <small>Replace</small>}
      </button>
      <p id={`${id}-hint`} className={invalidText ? 'wg-buyrow__error' : 'wg-helper'}>
        {invalidText ?? hint}
      </p>
    </div>
  );
}

/** A stored file in a dialog: a PDF as its pages, an image as such, anything else only as a download. */
export function FilePreview({
  title,
  cacheKey,
  load,
  downloadUrl,
  onClose,
}: {
  title: string;
  cacheKey: string;
  load: (signal: AbortSignal) => Promise<Blob>;
  downloadUrl: string;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: [...workingGroupKeys.all, 'file', cacheKey],
    queryFn: async ({ signal }) => withFileType(await load(signal)),
    staleTime: 60_000,
  });
  const blob = query.data;
  const kind = blob ? previewKind(blob.type) : null;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob || kind !== 'image' || typeof URL.createObjectURL !== 'function') return;
    const created = URL.createObjectURL(blob);
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [blob, kind]);
  return (
    <Modal open passiveModal size="lg" modalHeading={title} onRequestClose={onClose}>
      {query.isError ? (
        <InlineNotification kind="error" lowContrast hideCloseButton title="The file could not be loaded" />
      ) : !blob ? (
        <p className="wg-muted">Loading…</p>
      ) : kind === 'image' && url ? (
        <img className="wg-preview" src={url} alt={title} />
      ) : kind === 'pdf' ? (
        <PdfPages url={downloadUrl} name="PDF" />
      ) : (
        <p>
          This file cannot be shown here.{' '}
          <Link href={downloadUrl} download>
            Download it
          </Link>
        </p>
      )}
    </Modal>
  );
}
