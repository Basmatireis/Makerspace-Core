import { InlineLoading, InlineNotification, Link } from '@carbon/react';
import { useEffect, useRef, useState } from 'react';
import { NotAPdfError } from './pdfBytes';
import './pdf.scss';

/** Shows a same-origin PDF as canvases; the pdf.js renderer is imported only when this mounts (when it is shown). */
export function PdfPages({
  url,
  name = 'Lab Rules',
  onDone,
}: {
  url: string;
  /** What the document is called in the messages: "Loading …", "The … could not be displayed." */
  name?: string;
  /** Called once every page is rendered (true), or when the document could not be shown (false). */
  onDone?: (ok: boolean) => void;
}) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed' | 'intercepted'>('loading');
  const host = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    const controller = new AbortController();
    const container = host.current;
    if (!container) return;
    import('./renderPdf')
      .then(({ renderPdf }) => renderPdf(url, container, controller.signal, () => setStatus('ready')))
      .then(() => {
        setStatus('ready');
        if (!controller.signal.aborted) done.current?.(true);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        // Pages of the document before would pass for this one.
        container.replaceChildren();
        setStatus(error instanceof NotAPdfError ? 'intercepted' : 'failed');
        done.current?.(false);
      });
    return () => controller.abort();
  }, [url]);

  return (
    <div className="pdf-viewer">
      {status === 'loading' && <InlineLoading description={`Loading ${name}…`} />}
      {status === 'intercepted' && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title={`The ${name} could not be displayed.`}
          subtitle="This browser replaced the PDF with a page of its own. In Fully Kiosk, set View Remote PDF Files to Disabled."
        />
      )}
      {status === 'failed' && (
        <>
          {/* Carbon's InlineNotification throws on interactive children, so the link sits below it. */}
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title={`The ${name} could not be displayed.`}
            subtitle="Try again, or open the document in a separate tab."
          />
          <Link href={url} target="_blank" rel="noreferrer">
            Open in new tab
          </Link>
        </>
      )}
      <div ref={host} className="pdf-viewer__pages" />
    </div>
  );
}
