/* eslint-disable react-refresh/only-export-components -- the label hook and its controls belong together */
import { useEffect, useState } from 'react';
import { Checkbox, InlineLoading, InlineNotification, Modal, Stack } from '@carbon/react';
import type { FilamentSpool } from '../../../api/generated/models';
import type { Toast } from '../../../app/toasts';
import { useNotify } from '../shared/toasts';
import {
  lastTapeMm,
  LabelPrintError,
  labelPrintingSupported,
  printSpoolLabels,
  spoolLabel,
  useAutoPrintLabels,
} from './spoolLabels';

type LabelSpool = Pick<FilamentSpool, 'id' | 'displayId' | 'materialName'>;

const labelsText = (count: number) => (count === 1 ? 'label' : `${count} labels`);
const failureText = (error: unknown) =>
  error instanceof LabelPrintError ? error.message : 'The label printer could not be reached.';

/**
 * Label printing after spools were created: prints right away when the person wants that and the browser already
 * knows the printer, otherwise offers it in the success toast (a click may open the browser's printer chooser).
 */
export function useSpoolLabelsAfterCreate() {
  const notify = useNotify();
  const [auto] = useAutoPrintLabels();

  const printFromToast = (spools: LabelSpool[]) => async () => {
    try {
      if (await printSpoolLabels(spools, { prompt: true }))
        notify({ kind: 'success', title: `Printed ${labelsText(spools.length)}` });
    } catch (error) {
      notify({ kind: 'error', title: 'Label not printed', subtitle: failureText(error) });
    }
  };

  return async (spools: LabelSpool[], toast: Toast) => {
    if (spools.length === 0 || !labelPrintingSupported() || !auto) {
      notify(toast);
      return;
    }
    const offer = { label: `Print ${labelsText(spools.length)}`, run: () => void printFromToast(spools)() };
    try {
      if (await printSpoolLabels(spools, { prompt: false })) {
        notify({
          ...toast,
          subtitle: `${toast.subtitle ?? ''} ${spools.length === 1 ? 'Label' : 'Labels'} printed.`.trim(),
        });
      } else {
        notify({ ...toast, link: undefined, action: offer });
      }
    } catch (error) {
      notify(toast);
      notify({ kind: 'warning', title: 'Label not printed', subtitle: failureText(error), action: offer });
    }
  };
}

/** The "print labels after saving" choice in forms that create spools; nothing where the browser cannot print. */
export function PrintLabelsCheckbox({ id, count = 1 }: { id: string; count?: number }) {
  const [auto, setAuto] = useAutoPrintLabels();
  if (!labelPrintingSupported()) return null;
  return (
    <Checkbox
      id={id}
      labelText={`Print the spool ${count === 1 ? 'label' : 'labels'} after saving`}
      helperText="On the Brother P-touch D600 connected to this computer."
      checked={auto}
      onChange={(_, { checked }) => setAuto(checked)}
    />
  );
}

/** Previews and prints the label of one or more spools. */
export function PrintLabelModal({ spools, onClose }: { spools: LabelSpool[]; onClose: () => void }) {
  const notify = useNotify();
  const supported = labelPrintingSupported();
  // undefined while drawing, null when this browser cannot draw the preview.
  const [previews, setPreviews] = useState<string[] | null | undefined>(undefined);
  const [state, setState] = useState<{ pending: boolean; error: string | null }>({ pending: false, error: null });
  const key = spools.map((spool) => spool.id).join();

  useEffect(() => {
    let current = true;
    import('./printJob')
      .then(({ previewLabels }) => previewLabels(spools.map(spoolLabel), lastTapeMm()))
      .then(
        (images) => current && setPreviews(images),
        () => current && setPreviews(null),
      );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the spools are identified by their IDs
  }, [key]);

  const print = async () => {
    setState({ pending: true, error: null });
    try {
      if (await printSpoolLabels(spools, { prompt: true })) {
        notify({ kind: 'success', title: `Printed ${labelsText(spools.length)}` });
        onClose();
        return;
      }
      setState({ pending: false, error: 'No label printer was chosen.' });
    } catch (error) {
      setState({ pending: false, error: failureText(error) });
    }
  };

  return (
    <Modal
      open
      size="sm"
      modalHeading={spools.length === 1 ? `Print label for ${spools[0].displayId}` : `Print ${spools.length} labels`}
      primaryButtonText={state.pending ? 'Printing…' : 'Print'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={!supported || state.pending}
      onRequestClose={() => {
        if (!state.pending) onClose();
      }}
      onRequestSubmit={() => void print()}
    >
      <Stack gap={5}>
        {!supported && (
          <InlineNotification
            kind="info"
            lowContrast
            hideCloseButton
            title="Label printing needs Chrome or Edge"
            subtitle="Open the app in Chrome or Edge on the computer the label printer is connected to."
          />
        )}
        {state.error && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Label not printed"
            subtitle={state.error}
          />
        )}
        <p>
          Prints on the Brother P-touch D600 connected to this computer by USB. The first time, the browser asks which
          printer to use.
        </p>
        {previews === undefined ? (
          <InlineLoading description="Preparing the preview…" />
        ) : previews === null ? null : (
          <div className="mj-label-previews">
            {previews.map((src, index) => (
              <img
                key={spools[index].id}
                className="mj-label-preview"
                src={src}
                alt={`Label ${spools[index].displayId}`}
              />
            ))}
          </div>
        )}
        <p className="mj-secondary">
          Preview on {lastTapeMm()} mm tape; the printer's tape width is used when printing.
        </p>
      </Stack>
    </Modal>
  );
}
