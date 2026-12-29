import { lazy, Suspense, useRef, useState } from 'react';
import { Button } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import type { UnregisteredFilamentSpool } from '../../../api/generated/models';
import { waitingSpools } from '../detectedSpools';
import { detectedSpoolTagsQuery, unregisteredSpoolsQuery } from '../queries';
import { useCanConfirmSpools } from '../shared/useSpoolPermissions';

const RegisterSpoolModal = lazy(() =>
  import('../dialogs/RegisterSpoolModal').then((module) => ({ default: module.RegisterSpoolModal })),
);

/**
 * "Confirm spool" next to material a print took from a spool nobody registered yet. Nothing for people who may
 * not do that.
 */
export function ConfirmUnregisteredSpool({ id, describedBy }: { id: string | undefined; describedBy?: string }) {
  const allowed = useCanConfirmSpools();
  const button = useRef<HTMLButtonElement>(null);
  // The spool as it was when the dialog opened: a refetch without it must not close the dialog and lose the input.
  const [chosen, setChosen] = useState<UnregisteredFilamentSpool | null>(null);
  const used = useQuery({ ...unregisteredSpoolsQuery(), enabled: allowed && Boolean(id) });
  const tags = useQuery({ ...detectedSpoolTagsQuery(), enabled: allowed && chosen !== null });
  const spool = used.data?.items.find((item) => item.id === id);
  if (!allowed || (!spool && !chosen)) return null;
  const close = () => {
    setChosen(null);
    requestAnimationFrame(() => button.current?.focus());
  };
  return (
    <>
      <Button
        ref={button}
        kind="tertiary"
        size="sm"
        aria-describedby={describedBy}
        onClick={() => spool && setChosen(spool)}
      >
        Confirm spool
      </Button>
      {chosen && !tags.isPending && (
        <Suspense fallback={null}>
          <RegisterSpoolModal
            open
            detected={waitingSpools(tags.data?.items ?? [], [chosen])[0].tag}
            used={chosen}
            onClose={close}
          />
        </Suspense>
      )}
    </>
  );
}
