import {
  Button,
  ContainedList,
  ContainedListItem,
  InlineNotification,
  ProgressBar,
  Search,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableSelectRow,
  Tag,
  Tile,
} from '@carbon/react';
import { Add, ArrowLeft, Checkmark, Close, Scan, Renew, TagGroup } from '@carbon/icons-react';
import { useState } from 'react';
import type { DetectedTag, Machine, MachineStatus, Slot } from './mockData';
import { articleOf, useProto } from './protoState';
import type { Nav } from './screens';

const statusTag: Record<MachineStatus, { type: 'blue' | 'green' | 'red' | 'gray'; label: string }> = {
  printing: { type: 'blue', label: 'Printing' },
  idle: { type: 'green', label: 'Idle' },
  error: { type: 'red', label: 'Error' },
  offline: { type: 'gray', label: 'Offline' },
};

type Mode = { kind: 'overview' } | { kind: 'mount'; machineId: string; slotId: string };

/**
 * Machines & spools on the tablet, master and detail like a touch app: the machines down the left (anything that
 * needs a hand first), the chosen machine on the right with its state and one large card per filament slot. Each
 * card carries its own next action: Unmount for a spool, Mount or Create spool for a tag the printer reports, and
 * Mount spool or Scan for an empty slot. Mounting from the inventory is its own screen with a spool table.
 */
export function Machines({ nav }: { nav: Nav }) {
  const { machines, tags } = useProto();
  const needsHand = (machine: Machine) =>
    machine.status === 'error' || tags.some((tag) => tag.machineId === machine.id && emptySlot(machine, tag.slotId));
  const ordered = [...machines].sort((a, b) => Number(needsHand(b)) - Number(needsHand(a)));
  const [selectedId, setSelectedId] = useState(ordered[0]?.id ?? '');
  const [mode, setMode] = useState<Mode>({ kind: 'overview' });
  const selected = machines.find((machine) => machine.id === selectedId) ?? ordered[0];

  function createSpool(tag: DetectedTag | null, machine?: Machine, slot?: Slot) {
    nav.go({
      kind: 'new-spool',
      prefill: {
        tagId: tag?.id ?? null,
        articleId: tag?.articleId ?? null,
        mountAt: machine && slot ? `${machine.id}:${slot.id}` : null,
      },
    });
  }

  if (mode.kind === 'mount') {
    const machine = machines.find((item) => item.id === mode.machineId);
    const slot = machine?.slots.find((item) => item.id === mode.slotId);
    if (machine && slot)
      return <MountSpool machine={machine} slot={slot} onDone={() => setMode({ kind: 'overview' })} />;
  }

  return (
    <div className="proto-mx">
      <aside className="proto-mx__list">
        <ContainedList
          kind="on-page"
          size="xl"
          label="Machines"
          action={
            <Button kind="ghost" size="md" renderIcon={Add} onClick={() => createSpool(null)}>
              New spool
            </Button>
          }
        >
          {ordered.map((machine) => {
            const status = statusTag[machine.status];
            const detected = tags.filter((tag) => tag.machineId === machine.id && emptySlot(machine, tag.slotId));
            return (
              <ContainedListItem
                key={machine.id}
                className={machine.id === selected?.id ? 'proto-mx__item proto-mx__item--selected' : 'proto-mx__item'}
                onClick={() => setSelectedId(machine.id)}
              >
                <span className="proto-mx__itemrow">
                  <span className="proto-mx__itemname">{machine.name}</span>
                  <Tag type={status.type} size="sm">
                    {machine.status === 'printing' ? `${machine.progress} %` : status.label}
                  </Tag>
                </span>
                {detected.length > 0 && (
                  <span className="proto-mx__itemhint">
                    {detected.length} {detected.length === 1 ? 'tag' : 'tags'} detected
                  </span>
                )}
              </ContainedListItem>
            );
          })}
        </ContainedList>
      </aside>

      {selected && (
        <section className="proto-mx__detail" aria-label={selected.name}>
          <div className="proto-mx__detailhead">
            <h2 className="tablet-identify__title">{selected.name}</h2>
            <Tag type={statusTag[selected.status].type} size="md">
              {statusTag[selected.status].label}
            </Tag>
          </div>
          {selected.status === 'printing' && (
            <ProgressBar
              label={`Printing ${selected.progress} %`}
              helperText={selected.timeLeft}
              value={selected.progress}
              max={100}
              size="big"
            />
          )}
          {selected.status === 'error' && (
            <InlineNotification kind="error" lowContrast hideCloseButton title="Error" subtitle={selected.error} />
          )}
          {selected.status === 'offline' && (
            <InlineNotification
              kind="info"
              lowContrast
              hideCloseButton
              title="Offline"
              subtitle="Spools can still be mounted; the printer confirms them when it is back."
            />
          )}
          {selected.slots.length === 0 ? (
            <p className="tablet-home__lead proto-mx__noslots">This machine has no filament slots.</p>
          ) : (
            <div className="proto-mx__slots">
              {selected.slots.map((slot) => (
                <SlotCard
                  key={slot.id}
                  machine={selected}
                  slot={slot}
                  onMount={() => setMode({ kind: 'mount', machineId: selected.id, slotId: slot.id })}
                  onCreate={(tag) => createSpool(tag, selected, slot)}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function emptySlot(machine: Machine, slotId: string) {
  return !machine.slots.find((slot) => slot.id === slotId)?.spoolId;
}

function SlotCard({
  machine,
  slot,
  onMount,
  onCreate,
}: {
  machine: Machine;
  slot: Slot;
  onMount: () => void;
  onCreate: (tag: DetectedTag) => void;
}) {
  const { spools, tags, machines, mount } = useProto();
  const [confirm, setConfirm] = useState(false);
  const [scanning, setScanning] = useState(false);
  const spool = spools.find((item) => item.id === slot.spoolId);
  const article = spool ? articleOf(spool.articleId) : undefined;
  const detected = !spool ? tags.find((tag) => tag.machineId === machine.id && tag.slotId === slot.id) : undefined;
  const known = detected?.spoolId ? spools.find((item) => item.id === detected.spoolId) : undefined;
  const swatch = article?.hex ?? detected?.hex;

  return (
    <Tile className={detected ? 'proto-slotcard proto-slotcard--detected' : 'proto-slotcard'}>
      <span
        className={swatch ? 'proto-slotcard__band' : 'proto-slotcard__band proto-slotcard__band--empty'}
        style={swatch ? { background: swatch } : undefined}
        aria-hidden="true"
      />
      <p className="proto-slotcard__label">{slot.label}</p>

      {spool && article && (
        <>
          <p className="proto-slotcard__title">{article.name}</p>
          <p className="proto-slot__meta">{spool.id}</p>
          <ProgressBar
            label="Left"
            hideLabel
            value={Math.min(spool.remainingG, 1000)}
            max={1000}
            size="small"
            helperText={`${spool.remainingG} g left`}
          />
          {confirm ? (
            <div className="proto-slotcard__actions">
              <Button kind="danger" size="lg" renderIcon={Checkmark} onClick={() => mount(machine.id, slot.id, null)}>
                Unmount
              </Button>
              <Button kind="ghost" size="lg" renderIcon={Close} onClick={() => setConfirm(false)}>
                Keep
              </Button>
            </div>
          ) : (
            <div className="proto-slotcard__actions">
              <Button kind="tertiary" size="lg" renderIcon={Renew} onClick={() => setConfirm(true)}>
                Unmount
              </Button>
            </div>
          )}
        </>
      )}

      {!spool && detected && (
        <>
          <p className="proto-slotcard__title">{detected.description}</p>
          <p className="proto-slot__meta">
            Tag {detected.tag} · {known ? `spool ${known.id}, ${known.remainingG} g` : 'not in the inventory yet'}
          </p>
          <div className="proto-slotcard__actions">
            {known ? (
              <Button size="lg" renderIcon={Checkmark} onClick={() => mount(machine.id, slot.id, known.id)}>
                Mount {known.id}
              </Button>
            ) : (
              <Button size="lg" renderIcon={TagGroup} onClick={() => onCreate(detected)}>
                Create spool
              </Button>
            )}
          </div>
        </>
      )}

      {!spool && !detected && (
        <>
          <p className="proto-slotcard__title proto-slotcard__title--empty">Empty</p>
          {scanning ? (
            <div className="proto-slotcard__actions">
              <p className="proto-slot__meta">Hold the spool&apos;s tag to the reader…</p>
              <Button
                kind="ghost"
                size="lg"
                onClick={() => {
                  // Prototype: the scan finds the first spool that is not mounted anywhere.
                  const mounted = new Set(machines.flatMap((item) => item.slots.map((s) => s.spoolId)));
                  const free = spools.find((item) => !mounted.has(item.id));
                  if (free) mount(machine.id, slot.id, free.id);
                  setScanning(false);
                }}
              >
                Simulate scan
              </Button>
            </div>
          ) : (
            <div className="proto-slotcard__actions">
              <Button size="lg" renderIcon={Add} onClick={onMount}>
                Mount spool
              </Button>
              <Button kind="tertiary" size="lg" renderIcon={Scan} onClick={() => setScanning(true)}>
                Scan
              </Button>
            </div>
          )}
        </>
      )}
    </Tile>
  );
}

function MountSpool({ machine, slot, onDone }: { machine: Machine; slot: Slot; onDone: () => void }) {
  const { spools, machines, mount } = useProto();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const mounted = new Set(machines.flatMap((item) => item.slots.map((s) => s.spoolId)));
  const needle = query.trim().toLowerCase();
  const free = spools
    .filter((spool) => !mounted.has(spool.id))
    .filter((spool) => `${spool.id} ${articleOf(spool.articleId)?.name ?? ''}`.toLowerCase().includes(needle));

  return (
    <div className="proto-page proto-wizard">
      <h1 className="tablet-identify__title">
        Mount a spool{' '}
        <span className="proto-manualrun__eyebrow">
          · {machine.name}, {slot.label}
        </span>
      </h1>
      <div className="proto-persontable">
        <Search
          id="mount-search"
          size="lg"
          labelText="Search spools"
          placeholder="Spool number, material or colour"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <TableContainer>
          <Table size="xl" aria-label="Spools that are not mounted">
            <TableHead>
              <TableRow>
                <TableHeader aria-label="Select" />
                <TableHeader>Spool</TableHeader>
                <TableHeader>Material</TableHeader>
                <TableHeader>Left</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {free.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4}>No free spool found.</TableCell>
                </TableRow>
              )}
              {free.map((spool) => {
                const article = articleOf(spool.articleId);
                return (
                  <TableRow
                    key={spool.id}
                    isSelected={spool.id === chosen}
                    className="proto-persontable__row"
                    onClick={() => setChosen(spool.id)}
                  >
                    <TableSelectRow
                      radio
                      id={`mount-${spool.id}`}
                      name="mount-spool"
                      checked={spool.id === chosen}
                      ariaLabel={`Select ${spool.id}`}
                      onSelect={() => setChosen(spool.id)}
                    />
                    <TableCell>{spool.id}</TableCell>
                    <TableCell>
                      <span className="mj-inline">
                        <span className="mj-swatch" style={{ backgroundColor: article?.hex }} aria-hidden="true" />
                        <span>{article?.name}</span>
                      </span>
                    </TableCell>
                    <TableCell>{spool.remainingG} g</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </div>
      <div className="proto-wizard__nav">
        <Button kind="secondary" size="xl" renderIcon={ArrowLeft} onClick={onDone}>
          Back
        </Button>
        <Button
          size="xl"
          renderIcon={Checkmark}
          disabled={!chosen}
          onClick={() => {
            if (!chosen) return;
            mount(machine.id, slot.id, chosen);
            onDone();
          }}
        >
          Mount {chosen ?? ''}
        </Button>
      </div>
    </div>
  );
}
