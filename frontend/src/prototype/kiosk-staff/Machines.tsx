import {
  Button,
  ContainedList,
  ContainedListItem,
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
import { Add, ArrowLeft, Checkmark, Renew, TagGroup } from '@carbon/icons-react';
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
  // Only machines that load spools (3D printers) for now.
  const ordered = [...machines.filter((machine) => machine.kind === 'printer')].sort(
    (a, b) => Number(needsHand(b)) - Number(needsHand(a)),
  );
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
          {/* Always the same box and height, so the slot cards stay in place when switching machines. */}
          <Tile className="proto-mx__status">
            <div className="proto-mx__detailhead">
              <h2 className="proto-mx__name">{selected.name}</h2>
              <Tag type={statusTag[selected.status].type} size="md">
                {statusTag[selected.status].label}
              </Tag>
            </div>
            <div className="proto-mx__statusbody">
              {selected.status === 'printing' && (
                <ProgressBar
                  label={`Printing ${selected.progress} %`}
                  helperText={selected.timeLeft}
                  value={selected.progress}
                  max={100}
                  size="big"
                />
              )}
              {selected.status === 'idle' && <p className="proto-mx__statustext">Ready for the next print.</p>}
              {selected.status === 'error' && (
                <p className="proto-mx__statustext proto-mx__statustext--error">{selected.error}</p>
              )}
              {selected.status === 'offline' && (
                <p className="proto-mx__statustext">
                  Not connected. Spools can still be mounted; the printer confirms them when it is back.
                </p>
              )}
            </div>
          </Tile>
          {selected.slots.length > 0 && (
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

/** "PLA Basic · Jade White · Bambu" → colour as the headline, material and brand below. */
function describe(articleId: string | null | undefined) {
  const article = articleId ? articleOf(articleId) : undefined;
  if (!article) return { colour: 'Unknown filament', detail: '', hex: undefined };
  const [material, colour, brand] = article.name.split(' · ');
  return { colour: colour ?? article.name, detail: [material, brand].filter(Boolean).join(' · '), hex: article.hex };
}

/**
 * One filament slot, reduced to what a supervisor needs at a glance: the colour (band and name), material and brand,
 * how much is left, and the one action that fits. A tag the printer reports shows its filament the same way.
 */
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
  const { spools, tags, mount } = useProto();
  const [confirm, setConfirm] = useState(false);
  const spool = spools.find((item) => item.id === slot.spoolId);
  const detected = !spool ? tags.find((tag) => tag.machineId === machine.id && tag.slotId === slot.id) : undefined;
  const known = detected?.spoolId ? spools.find((item) => item.id === detected.spoolId) : undefined;
  const filament = describe(spool?.articleId ?? detected?.articleId);
  const hex = spool || detected ? (filament.hex ?? detected?.hex) : undefined;
  const left = spool?.remainingG ?? known?.remainingG;

  return (
    <Tile className={detected ? 'proto-slotcard proto-slotcard--detected' : 'proto-slotcard'}>
      <span
        className={hex ? 'proto-slotcard__band' : 'proto-slotcard__band proto-slotcard__band--empty'}
        style={hex ? { background: hex } : undefined}
        aria-hidden="true"
      />
      <div className="proto-slotcard__eyebrow">
        <span>{slot.label}</span>
        {spool && <span>{spool.id}</span>}
        {detected && (
          <Tag type={known ? 'blue' : 'purple'} size="sm">
            {known ? 'Detected' : 'New tag'}
          </Tag>
        )}
      </div>

      {spool || detected ? (
        <div className="proto-slotcard__body">
          <p className="proto-slotcard__title">{filament.colour}</p>
          <p className="proto-slotcard__detail">{filament.detail}</p>
          {left !== undefined && (
            <div className="proto-slotcard__left">
              <span className="proto-slotcard__grams">{left} g</span>
              <ProgressBar label="Left" hideLabel value={Math.min(left, 1000)} max={1000} size="small" />
            </div>
          )}
        </div>
      ) : (
        <div className="proto-slotcard__body">
          <p className="proto-slotcard__title proto-slotcard__title--empty">Empty</p>
        </div>
      )}

      <div className="proto-slotcard__actions">
        {spool &&
          (confirm ? (
            <>
              <Button kind="danger" size="lg" onClick={() => mount(machine.id, slot.id, null)}>
                Unmount
              </Button>
              <Button kind="ghost" size="lg" onClick={() => setConfirm(false)}>
                Keep
              </Button>
            </>
          ) : (
            <Button kind="tertiary" size="lg" renderIcon={Renew} onClick={() => setConfirm(true)}>
              Unmount
            </Button>
          ))}
        {detected && known && (
          <Button size="lg" renderIcon={Checkmark} onClick={() => mount(machine.id, slot.id, known.id)}>
            Mount {known.id}
          </Button>
        )}
        {detected && !known && (
          <Button size="lg" renderIcon={TagGroup} onClick={() => onCreate(detected)}>
            Create spool
          </Button>
        )}
        {!spool && !detected && (
          <Button size="lg" renderIcon={Add} onClick={onMount}>
            Mount spool
          </Button>
        )}
      </div>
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
