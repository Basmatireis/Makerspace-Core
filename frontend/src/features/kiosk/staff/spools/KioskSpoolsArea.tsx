import { InlineLoading, InlineNotification } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { kioskSpoolErrorText } from '../errors';
import { kioskPrintersQuery } from '../queries';
import { useLockOnRefusal } from '../useLockOnRefusal';
import { MountSpool } from './MountSpool';
import { NewSpool, type SpoolPrefill } from './NewSpool';
import { PrinterDetail } from './PrinterDetail';
import { PrinterTiles } from './PrinterTiles';
import '../../../machinelogbook/shared/shared.scss';
import '../../../machinelogbook/styles/jobs.scss';
import '../../../machinelogbook/jobs/jobs.scss';
import '../kioskStaffJobs.scss';
import './kioskSpools.scss';

type View =
  | { kind: 'printers' }
  | { kind: 'printer'; printerId: string }
  | { kind: 'mount'; printerId: string; slotId: string }
  | { kind: 'new-spool'; printerId?: string; prefill: SpoolPrefill };

/**
 * "Machines & spools" of the kiosk's staff area: the printers with what their slots hold, a printer's slots, mounting a
 * spool and registering a new one. Loaded on demand from the staff area; a refused unlock locks the area.
 */
export default function KioskSpoolsArea({ onLocked }: { onLocked: () => void }) {
  useLockOnRefusal(onLocked);
  const [view, setView] = useState<View>({ kind: 'printers' });
  const [created, setCreated] = useState<{ displayId: string; mounted: boolean } | null>(null);
  const printers = useQuery(kioskPrintersQuery());

  if (printers.isPending) return <InlineLoading description="Loading printers…" />;
  if (printers.isError) {
    return (
      <InlineNotification
        kind="error"
        lowContrast
        hideCloseButton
        title="Printers could not be loaded"
        subtitle={kioskSpoolErrorText(printers.error)}
      />
    );
  }
  const list = printers.data.printers;
  const find = (id?: string) => list.find((printer) => printer.id === id);
  const back = (printerId?: string) => {
    const printer = find(printerId);
    setView(printer ? { kind: 'printer', printerId: printer.id } : { kind: 'printers' });
  };
  const notice = created && (
    <InlineNotification
      kind="success"
      lowContrast
      title="Spool created"
      subtitle={
        created.mounted ? `${created.displayId} is registered and mounted.` : `${created.displayId} is registered.`
      }
      onClose={() => setCreated(null)}
    />
  );

  switch (view.kind) {
    case 'mount': {
      const printer = find(view.printerId);
      const slot = printer?.slots.find((item) => item.id === view.slotId);
      if (printer && slot) return <MountSpool printer={printer} slot={slot} onDone={() => back(printer.id)} />;
      break;
    }
    case 'new-spool':
      return (
        <NewSpool
          printers={list}
          prefill={view.prefill}
          onCancel={() => back(view.printerId)}
          onCreated={(displayId, mounted) => {
            setCreated({ displayId, mounted });
            back(view.printerId);
          }}
        />
      );
    case 'printer': {
      const printer = find(view.printerId);
      if (printer) {
        return (
          <PrinterDetail
            printer={printer}
            notice={notice}
            onBack={() => setView({ kind: 'printers' })}
            onMount={(slot) => setView({ kind: 'mount', printerId: printer.id, slotId: slot.id })}
            onNewSpool={(prefill) => setView({ kind: 'new-spool', printerId: printer.id, prefill })}
          />
        );
      }
      break;
    }
    default:
      break;
  }
  return (
    <PrinterTiles
      printers={list}
      notice={notice}
      onOpen={(printer) => setView({ kind: 'printer', printerId: printer.id })}
      onNewSpool={() => setView({ kind: 'new-spool', prefill: {} })}
    />
  );
}
