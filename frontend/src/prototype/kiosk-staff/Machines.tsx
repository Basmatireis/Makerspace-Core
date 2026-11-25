import { Button, ActionableNotification, ProgressBar, Tag, Tile } from '@carbon/react';
import { Add } from '@carbon/icons-react';
import { useState } from 'react';
import type { Machine, MachineStatus, Slot } from './mockData';
import { articleOf, useProto } from './protoState';
import { SlotDialog } from './SlotDialog';
import { BackToMenu } from './StaffMenu';
import type { Nav } from './screens';

const statusTag: Record<MachineStatus, { type: 'blue' | 'green' | 'red' | 'gray'; label: string }> = {
  printing: { type: 'blue', label: 'Printing' },
  idle: { type: 'green', label: 'Idle' },
  error: { type: 'red', label: 'Error' },
  offline: { type: 'gray', label: 'Offline' },
};

export function Machines({ nav }: { nav: Nav }) {
  const { machines, tags } = useProto();
  const [open, setOpen] = useState<{ machine: Machine; slot: Slot } | null>(null);
  const unlinked = tags.filter((tag) => !tag.spoolId);

  function createFromTag(tagId: string | null) {
    const tag = tags.find((item) => item.id === tagId);
    nav.go({
      kind: 'new-spool',
      prefill: { tagId, articleId: tag?.articleId ?? null, mountAt: tag ? `${tag.machineId}:${tag.slotId}` : null },
    });
  }

  return (
    <div className="proto-page">
      <div className="proto-page__head">
        <BackToMenu nav={nav} />
        <Button size="lg" renderIcon={Add} onClick={() => createFromTag(null)}>
          New spool
        </Button>
      </div>
      <h1 className="tablet-identify__title">Machines &amp; spools</h1>
      {unlinked.length > 0 && (
        <ActionableNotification
          inline
          kind="info"
          lowContrast
          hideCloseButton
          title="Detected"
          subtitle={`${unlinked.length} ${unlinked.length === 1 ? 'tag' : 'tags'} detected that ${
            unlinked.length === 1 ? 'is' : 'are'
          } not linked to a spool`}
          actionButtonLabel="Create spool"
          onActionButtonClick={() => createFromTag(unlinked[0]?.id ?? null)}
        />
      )}
      <div className="proto-machines">
        {machines.map((machine) => (
          <MachineTile key={machine.id} machine={machine} onSlot={(slot) => setOpen({ machine, slot })} />
        ))}
      </div>
      {open && (
        <SlotDialog
          // The dialog reads the live state, so a mount shows up at once.
          machine={machines.find((m) => m.id === open.machine.id) ?? open.machine}
          slotId={open.slot.id}
          onClose={() => setOpen(null)}
          onCreate={createFromTag}
        />
      )}
    </div>
  );
}

function MachineTile({ machine, onSlot }: { machine: Machine; onSlot: (slot: Slot) => void }) {
  const { spools, tags } = useProto();
  const status = statusTag[machine.status];
  return (
    <Tile className="proto-machine">
      <div className="proto-machine__head">
        <h2 className="proto-machine__name">{machine.name}</h2>
        <Tag type={status.type} size="md">
          {status.label}
        </Tag>
      </div>
      {machine.status === 'printing' && (
        <ProgressBar
          label={`Printing ${machine.progress} %`}
          helperText={machine.timeLeft}
          value={machine.progress}
          max={100}
          size="big"
        />
      )}
      {machine.status === 'error' && <p className="proto-machine__error">{machine.error}</p>}
      {machine.status === 'idle' && machine.kind === 'laser' && <p className="proto-machine__meta">Ready</p>}
      {machine.slots.length > 0 && (
        <div className="proto-slots">
          {machine.slots.map((slot) => {
            const spool = spools.find((item) => item.id === slot.spoolId);
            const article = spool ? articleOf(spool.articleId) : undefined;
            const detected = !spool && tags.some((tag) => tag.machineId === machine.id && tag.slotId === slot.id);
            return (
              <Button
                key={slot.id}
                kind="ghost"
                className="proto-slot"
                onClick={() => onSlot(slot)}
                aria-label={`${machine.name} ${slot.label}`}
              >
                <span className="proto-slot__swatch" style={article ? { background: article.hex } : undefined} />
                <span className="proto-slot__text">
                  <span className="proto-slot__label">{slot.label}</span>
                  {spool && article ? (
                    <>
                      <span className="proto-slot__material">{article.material}</span>
                      <span className="proto-slot__meta">
                        {spool.id} · {spool.remainingG} g
                      </span>
                    </>
                  ) : (
                    <span className="proto-slot__material proto-slot__material--empty">
                      Empty{detected ? ' · tag detected' : ''}
                    </span>
                  )}
                </span>
              </Button>
            );
          })}
        </div>
      )}
    </Tile>
  );
}
