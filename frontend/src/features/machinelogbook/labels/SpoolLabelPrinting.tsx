/* eslint-disable react-refresh/only-export-components -- the label hook and its controls belong together */
import { useEffect, useRef, useState } from 'react';
import { Checkbox, InlineLoading, InlineNotification, Modal, Select, SelectItem, Stack } from '@carbon/react';
import type { Toast } from '../../../app/toasts';
import { useNotify } from '../shared/toasts';
import {
  printSpoolLabels,
  spoolLabel,
  tapeWidths,
  useAutoPrintLabels,
  useLabelTape,
  type LabelSpool,
  type TapeMm,
} from './spoolLabels';

const labelsText = (count: number) => (count === 1 ? 'label' : `${count} labels`);

/** After spools were created: the success toast, then the label print dialog when the person wants it. */
export function useSpoolLabelsAfterCreate() {
  const notify = useNotify();
  const [auto] = useAutoPrintLabels();
  return async (spools: LabelSpool[], toast: Toast) => {
    notify(toast);
    if (spools.length === 0 || !auto) return;
    try {
      await printSpoolLabels(spools);
    } catch {
      notify({
        kind: 'warning',
        title: `The ${labelsText(spools.length)} could not be printed`,
        subtitle: 'Print them from the spool with Print label.',
      });
    }
  };
}

/** The "print labels after saving" choice in forms that create spools. */
export function PrintLabelsCheckbox({ id, count = 1 }: { id: string; count?: number }) {
  const [auto, setAuto] = useAutoPrintLabels();
  const [tape] = useLabelTape();
  return (
    <Checkbox
      id={id}
      labelText={`Print the spool ${count === 1 ? 'label' : 'labels'} after saving`}
      helperText={`Opens the print dialog for the label printer, on ${tape} mm tape. Print label on a spool changes the tape.`}
      checked={auto}
      onChange={(_, { checked }) => setAuto(checked)}
    />
  );
}

/** Shows the labels as they will print, twice their size. */
function LabelPreviews({ spools, tape }: { spools: LabelSpool[]; tape: TapeMm }) {
  const container = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const key = spools.map((spool) => spool.id).join();

  useEffect(() => {
    let current = true;
    import('./labelDocument')
      .then(({ previewLabels }) => {
        if (!current || !container.current) return;
        container.current.replaceChildren(...previewLabels(document, spools.map(spoolLabel), tape));
        setState('ready');
      })
      .catch(() => current && setState('failed'));
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the spools are identified by their IDs
  }, [key, tape]);

  return (
    <>
      {state === 'loading' && <InlineLoading description="Preparing the preview…" />}
      <div ref={container} className="mj-label-previews" hidden={state !== 'ready'} />
    </>
  );
}

/** Previews and prints the label of one or more spools. */
export function PrintLabelModal({ spools, onClose }: { spools: LabelSpool[]; onClose: () => void }) {
  const [tape, setTape] = useLabelTape();
  const [state, setState] = useState<{ pending: boolean; failed: boolean }>({ pending: false, failed: false });

  const print = async () => {
    setState({ pending: true, failed: false });
    try {
      await printSpoolLabels(spools);
      onClose();
    } catch {
      setState({ pending: false, failed: true });
    }
  };

  return (
    <Modal
      open
      size="sm"
      modalHeading={spools.length === 1 ? `Print label for ${spools[0].displayId}` : `Print ${spools.length} labels`}
      primaryButtonText={state.pending ? 'Opening…' : 'Print'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={state.pending}
      onRequestClose={() => {
        if (!state.pending) onClose();
      }}
      onRequestSubmit={() => void print()}
    >
      <Stack gap={5}>
        {state.failed && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="The print dialog could not be opened"
            subtitle="Try again, or reload the page."
          />
        )}
        <p>
          Opens the print dialog. Choose the Brother P-touch D600 there, with margins set to none and scale to 100 %.
        </p>
        <Select
          id="spool-label-tape"
          labelText="Tape width"
          helperText="The tape in the printer; remembered in this browser."
          value={String(tape)}
          onChange={(event) => setTape(Number(event.target.value) as TapeMm)}
        >
          {tapeWidths.map((width) => (
            <SelectItem key={width} value={String(width)} text={`${width} mm`} />
          ))}
        </Select>
        <LabelPreviews spools={spools} tape={tape} />
      </Stack>
    </Modal>
  );
}
