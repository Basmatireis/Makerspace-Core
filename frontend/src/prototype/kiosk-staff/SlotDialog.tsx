import { Button, ContainedList, ContainedListItem, ContentSwitcher, Modal, Search, Switch, Tag } from '@carbon/react';
import { TrashCan } from '@carbon/icons-react';
import { useState } from 'react';
import type { Machine } from './mockData';
import { articleOf, useProto } from './protoState';

type Way = 'detected' | 'scan' | 'choose';
const ways: Way[] = ['detected', 'scan', 'choose'];

export function SlotDialog({
  machine,
  slotId,
  onClose,
  onCreate,
}: {
  machine: Machine;
  slotId: string;
  onClose: () => void;
  onCreate: (tagId: string | null) => void;
}) {
  const { spools, tags, machines, mount } = useProto();
  const slot = machine.slots.find((item) => item.id === slotId);
  const mounted = spools.find((spool) => spool.id === slot?.spoolId);
  const detected = tags.find((tag) => tag.machineId === machine.id && tag.slotId === slotId);
  const [way, setWay] = useState<Way>(detected ? 'detected' : 'choose');
  const [confirming, setConfirming] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [query, setQuery] = useState('');
  if (!slot) return null;

  const inUse = new Set(machines.flatMap((m) => m.slots.map((s) => s.spoolId)));
  const free = spools.filter((spool) => !inUse.has(spool.id));
  const matches = free.filter((spool) =>
    `${spool.id} ${articleOf(spool.articleId)?.name ?? ''}`.toLowerCase().includes(query.toLowerCase()),
  );
  const match = detected?.spoolId ? spools.find((spool) => spool.id === detected.spoolId) : undefined;
  const scanTarget = free[0];

  function mountSpool(spoolId: string) {
    mount(machine.id, slotId, spoolId);
    onClose();
  }

  return (
    <Modal
      open
      passiveModal
      size="md"
      modalHeading={`${slot.label} · ${machine.name}`}
      modalLabel="Slot"
      onRequestClose={onClose}
    >
      {mounted ? (
        <div className="proto-dialog">
          <p>
            {mounted.id} · {articleOf(mounted.articleId)?.name}
          </p>
          <p className="proto-slot__meta">{mounted.remainingG} g left</p>
          {confirming ? (
            <div className="proto-dialog__confirm">
              <p>
                Unmount {mounted.id} from {slot.label}?
              </p>
              <Button
                kind="danger"
                size="lg"
                onClick={() => {
                  mount(machine.id, slotId, null);
                  onClose();
                }}
              >
                Unmount
              </Button>
              <Button kind="ghost" size="lg" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button kind="danger--ghost" size="lg" renderIcon={TrashCan} onClick={() => setConfirming(true)}>
              Unmount
            </Button>
          )}
        </div>
      ) : (
        <div className="proto-dialog">
          <p>Mount a spool</p>
          <ContentSwitcher
            size="lg"
            selectedIndex={ways.indexOf(way)}
            onChange={({ index }) => setWay(ways[index ?? 0] ?? 'choose')}
          >
            <Switch name="detected" text="Detected" disabled={!detected} />
            <Switch name="scan" text="Scan" />
            <Switch name="choose" text="Choose" />
          </ContentSwitcher>

          {way === 'detected' && detected && (
            <div className="proto-dialog__panel">
              <p>The printer reports a tag in this slot.</p>
              <p className="proto-slot__meta">
                {detected.description} · tag {detected.tag}
              </p>
              {match ? (
                <>
                  <Tag type="green" size="md">
                    In inventory: {match.id} · {match.remainingG} g
                  </Tag>
                  <Button size="lg" onClick={() => mountSpool(match.id)}>
                    Mount {match.id}
                  </Button>
                </>
              ) : (
                <>
                  <Tag type="gray" size="md">
                    Not in inventory yet
                  </Tag>
                  <Button size="lg" onClick={() => onCreate(detected.id)}>
                    Create spool from this tag
                  </Button>
                </>
              )}
            </div>
          )}
          {way === 'detected' && !detected && <p className="proto-slot__meta">No tag detected in this slot.</p>}

          {way === 'scan' && (
            <div className="proto-dialog__panel">
              <p>Hold the spool&apos;s NFC tag to the reader</p>
              {!scanned && (
                <Button kind="tertiary" size="lg" onClick={() => setScanned(true)}>
                  Simulate scan
                </Button>
              )}
              {scanned && scanTarget && (
                <>
                  <Tag type="green" size="md">
                    Found {scanTarget.id} · {articleOf(scanTarget.articleId)?.name}
                  </Tag>
                  <Button size="lg" onClick={() => mountSpool(scanTarget.id)}>
                    Mount {scanTarget.id}
                  </Button>
                </>
              )}
              {scanned && !scanTarget && <p className="proto-slot__meta">No free spool in the mock inventory.</p>}
            </div>
          )}

          {way === 'choose' && (
            <div className="proto-dialog__panel">
              <Search
                size="lg"
                labelText="Search spools"
                placeholder="Spool number or article"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <div className="proto-dialog__list">
                <ContainedList kind="on-page" size="lg" label="Spools not mounted">
                  {matches.length === 0 && <ContainedListItem>No spool found.</ContainedListItem>}
                  {matches.map((spool) => (
                    <ContainedListItem key={spool.id} onClick={() => mountSpool(spool.id)}>
                      <span className="proto-pick">
                        <span className="proto-slot__swatch" style={{ background: articleOf(spool.articleId)?.hex }} />
                        <span>
                          {spool.id} · {articleOf(spool.articleId)?.name}
                        </span>
                        <span className="proto-slot__meta">{spool.remainingG} g</span>
                      </span>
                    </ContainedListItem>
                  ))}
                </ContainedList>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
