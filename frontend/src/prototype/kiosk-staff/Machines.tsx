import {
  Button,
  ClickableTile,
  ContentSwitcher,
  ProgressBar,
  Search,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableSelectRow,
  Tag,
  TextInput,
  Tile,
} from '@carbon/react';
import {
  Add,
  ArrowLeft,
  ArrowRight,
  Checkmark,
  InformationFilled,
  Renew,
  TagGroup,
  WarningFilled,
} from '@carbon/icons-react';
import { useState } from 'react';
import { FuzzySelectField } from '../../app/components/FuzzyComboBox';
import type { DetectedTag, Machine, MachineStatus, Slot, Spool } from './mockData';
import { filamentArticles } from './mockData';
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
  const { machines, tags, spools } = useProto();
  const stateOf = (machine: Machine, slot: Slot) => slotState(machine, slot, spools, tags);
  const attention = (machine: Machine) =>
    machine.slots.filter((slot) => ['mismatch', 'untagged', 'newtag'].includes(stateOf(machine, slot).kind)).length;
  // Only machines that load spools (3D printers) for now; the ones that need a hand come first.
  const ordered = [...machines.filter((machine) => machine.kind === 'printer')].sort(
    (a, b) => Number(b.status === 'error' || attention(b) > 0) - Number(a.status === 'error' || attention(a) > 0),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'overview' });
  const selected = machines.find((machine) => machine.id === selectedId);

  function createSpool(tag: DetectedTag | null, machine?: Machine, slot?: Slot) {
    nav.go({
      kind: 'new-spool',
      prefill: {
        tagId: tag?.tag ? tag.id : null,
        articleId: tag?.articleId ?? null,
        mountAt: machine && slot ? `${machine.id}:${slot.id}` : null,
        material: tag?.material,
      },
    });
  }

  if (mode.kind === 'mount') {
    const machine = machines.find((item) => item.id === mode.machineId);
    const slot = machine?.slots.find((item) => item.id === mode.slotId);
    if (machine && slot)
      return <MountSpool machine={machine} slot={slot} onDone={() => setMode({ kind: 'overview' })} />;
  }

  // Overview: one tile per printer, side by side and swipeable, with state and slot colours at a glance.
  if (!selected) {
    return (
      <div className="proto-page proto-printers">
        <div className="proto-page__head">
          <h1 className="tablet-identify__title">Printers</h1>
          <Button kind="tertiary" size="lg" renderIcon={Add} onClick={() => createSpool(null)}>
            New spool
          </Button>
        </div>
        <div className="proto-printers__row">
          {ordered.map((machine) => {
            const status = statusTag[machine.status];
            const count = attention(machine);
            return (
              <ClickableTile
                key={machine.id}
                className={count > 0 ? 'proto-printer proto-printer--attention' : 'proto-printer'}
                onClick={() => setSelectedId(machine.id)}
              >
                <span className="proto-printer__head">
                  <span className="proto-mx__name">{machine.name}</span>
                  <Tag type={status.type} size="md">
                    {status.label}
                  </Tag>
                </span>
                <span className="proto-printer__state">
                  {machine.status === 'printing' && (
                    <ProgressBar
                      label={`Printing ${machine.progress} %`}
                      helperText={machine.timeLeft}
                      value={machine.progress}
                      max={100}
                      size="big"
                    />
                  )}
                  {machine.status === 'idle' && <span className="proto-mx__statustext">Ready for the next print.</span>}
                  {machine.status === 'error' && (
                    <span className="proto-mx__statustext proto-mx__statustext--error">{machine.error}</span>
                  )}
                  {machine.status === 'offline' && <span className="proto-mx__statustext">Not connected.</span>}
                </span>
                <span className="proto-printer__slots" aria-label="Filament slots">
                  {machine.slots.map((slot) => {
                    const state = stateOf(machine, slot);
                    return (
                      <span key={slot.id} className={`proto-printer__slot proto-printer__slot--${state.kind}`}>
                        <span
                          className={
                            state.hex ? 'proto-printer__swatch' : 'proto-printer__swatch proto-printer__swatch--empty'
                          }
                          style={state.hex ? { background: state.hex } : undefined}
                        >
                          {['mismatch', 'untagged', 'newtag'].includes(state.kind) && (
                            <WarningFilled size={20} aria-hidden="true" />
                          )}
                        </span>
                        <span className="proto-printer__slotlabel">
                          {slot.label.replace('AMS ', '').replace('External', 'Ext').replace('Spool holder', 'Spool')}
                        </span>
                      </span>
                    );
                  })}
                </span>
                <span
                  className={count > 0 ? 'proto-printer__foot proto-printer__foot--attention' : 'proto-printer__foot'}
                >
                  {count > 0 ? `${count} ${count === 1 ? 'slot needs' : 'slots need'} a hand` : 'All slots fine'}
                  <ArrowRight size={20} aria-hidden="true" />
                </span>
              </ClickableTile>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <section className="proto-page proto-mx__detail" aria-label={selected.name}>
      <div className="proto-page__head">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={() => setSelectedId(null)}>
          All printers
        </Button>
        <Button kind="tertiary" size="lg" renderIcon={Add} onClick={() => createSpool(null)}>
          New spool
        </Button>
      </div>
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
  );
}

/** What a slot holds and whether it needs a hand, for the overview tiles. */
function slotState(
  machine: Machine,
  slot: Slot,
  spools: Spool[],
  tags: DetectedTag[],
): { kind: 'ok' | 'own' | 'empty' | 'mismatch' | 'untagged' | 'newtag'; hex?: string } {
  const spool = spools.find((item) => item.id === slot.spoolId);
  const report = tags.find((tag) => tag.machineId === machine.id && tag.slotId === slot.id);
  if (spool) {
    const hex = articleOf(spool.articleId)?.hex;
    return report && reportDiffers(spool.articleId, spool.id, report) ? { kind: 'mismatch', hex } : { kind: 'ok', hex };
  }
  if (slot.own) return { kind: 'own', hex: undefined };
  if (report) return { kind: report.tag ? 'newtag' : 'untagged', hex: report.hex };
  return { kind: 'empty' };
}

/** The strip under a slot's colour band that says the slot needs a hand, in the colour of how urgent it is. */
function SlotAlert({ kind, text }: { kind: 'error' | 'warning' | 'info'; text: string }) {
  const Icon = kind === 'info' ? InformationFilled : WarningFilled;
  return (
    <p className={`proto-slotcard__alert proto-slotcard__alert--${kind}`} role="status">
      <Icon size={16} aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}

/**
 * Whether the printer's report for a slot contradicts the spool the system has mounted there: another spool's tag, an
 * unknown tag, or (without a tag) a different material or colour.
 */
function reportDiffers(articleId: string, spoolId: string, report: DetectedTag) {
  if (report.tag) return report.spoolId !== spoolId;
  const article = articleOf(articleId);
  return !article || !article.material.startsWith(report.material ?? '') || article.hex !== report.hex;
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
  const { spools, tags, mount, dismissReport } = useProto();
  const [confirm, setConfirm] = useState(false);
  const spool = spools.find((item) => item.id === slot.spoolId);
  const report = tags.find((tag) => tag.machineId === machine.id && tag.slotId === slot.id);
  const mismatch = spool && report && reportDiffers(spool.articleId, spool.id, report) ? report : undefined;
  const detected = !spool && !slot.own ? report : undefined;
  const known = detected?.spoolId ? spools.find((item) => item.id === detected.spoolId) : undefined;
  const untagged = detected && !detected.tag ? detected : undefined;
  const tagged = detected?.tag ? detected : undefined;
  const filament = untagged
    ? {
        colour: untagged.description.split(' · ')[1] ?? untagged.description,
        detail: `${untagged.material ?? ''} · reported by the printer`,
        hex: untagged.hex,
      }
    : describe(spool?.articleId ?? detected?.articleId);
  const hex = spool || detected ? (filament.hex ?? detected?.hex) : undefined;
  const left = spool?.remainingG ?? known?.remainingG;

  if (spool && mismatch) {
    const system = describe(spool.articleId);
    const reportedSpool = mismatch.spoolId ? spools.find((item) => item.id === mismatch.spoolId) : undefined;
    const printer = mismatch.tag
      ? describe(mismatch.articleId)
      : {
          colour: mismatch.description.split(' · ')[1] ?? mismatch.description,
          detail: mismatch.material ?? '',
          hex: mismatch.hex,
        };
    return (
      <Tile className="proto-slotcard proto-slotcard--mismatch">
        <span className="proto-slotcard__band proto-slotcard__band--split" aria-hidden="true">
          <span style={{ background: system.hex }} />
          <span style={{ background: printer.hex ?? mismatch.hex }} />
        </span>
        <SlotAlert kind="error" text="Mismatch · check this slot" />
        <div className="proto-slotcard__eyebrow">
          <span>{slot.label}</span>
        </div>
        {/* Each side carries its own button, so it is clear which one wins. */}
        <div className="proto-slotcard__compare">
          <section className="proto-slotcard__side">
            <p className="proto-slotcard__sidelabel">
              <span className="proto-slotcard__dot" style={{ background: system.hex }} aria-hidden="true" />
              In the system
            </p>
            <p className="proto-slotcard__sidetext">
              {system.colour} · {system.detail}
            </p>
            <p className="proto-slotcard__sub">{spool.id}</p>
            <Button kind="tertiary" size="md" onClick={() => dismissReport(mismatch.id)}>
              Keep this spool
            </Button>
          </section>
          <section className="proto-slotcard__side">
            <p className="proto-slotcard__sidelabel">
              <span
                className="proto-slotcard__dot"
                style={{ background: printer.hex ?? mismatch.hex }}
                aria-hidden="true"
              />
              Printer reports
            </p>
            <p className="proto-slotcard__sidetext">
              {printer.colour} · {printer.detail}
            </p>
            <p className="proto-slotcard__sub">
              {reportedSpool ? reportedSpool.id : mismatch.tag ? 'unknown tag' : 'no tag, set on the printer'}
            </p>
            {reportedSpool ? (
              <Button size="md" onClick={() => mount(machine.id, slot.id, reportedSpool.id)}>
                Switch to this spool
              </Button>
            ) : mismatch.tag ? (
              <Button size="md" onClick={() => onCreate(mismatch)}>
                Create this spool
              </Button>
            ) : (
              <Button size="md" onClick={onMount}>
                Mount the right spool
              </Button>
            )}
          </section>
        </div>
      </Tile>
    );
  }

  return (
    <Tile className={detected ? 'proto-slotcard proto-slotcard--detected' : 'proto-slotcard'}>
      {/* Filament the recipient brought: no inventory spool, only what was typed when mounting it. */}
      <span
        className={hex ? 'proto-slotcard__band' : 'proto-slotcard__band proto-slotcard__band--empty'}
        style={hex ? { background: hex } : undefined}
        aria-hidden="true"
      />
      {tagged && <SlotAlert kind="info" text={known ? 'Detected spool · mount it' : 'New tag · create the spool'} />}
      {untagged && <SlotAlert kind="warning" text="No tag · mount or create" />}
      <div className="proto-slotcard__eyebrow">
        <span>{slot.label}</span>
        {spool && <span className="proto-slotcard__id">{spool.id}</span>}

        {slot.own && (
          <Tag type="teal" size="sm">
            Own filament
          </Tag>
        )}
      </div>

      {slot.own ? (
        <div className="proto-slotcard__body">
          <p className="proto-slotcard__title">{slot.own.label}</p>
          <p className="proto-slotcard__detail">{slot.own.material} · recipient&apos;s own, not from stock</p>
        </div>
      ) : spool || detected ? (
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
        {(spool || slot.own) &&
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
        {tagged && known && (
          <Button size="lg" renderIcon={Checkmark} onClick={() => mount(machine.id, slot.id, known.id)}>
            Mount
          </Button>
        )}
        {tagged && !known && (
          <Button size="lg" renderIcon={TagGroup} onClick={() => onCreate(tagged)}>
            Create spool
          </Button>
        )}
        {/* Untagged filament: either a spool from the inventory (or the recipient's own) or a new spool. */}
        {untagged && (
          <>
            <Button size="lg" onClick={onMount}>
              Mount
            </Button>
            <Button kind="tertiary" size="lg" onClick={() => onCreate(untagged)}>
              New spool
            </Button>
          </>
        )}
        {!spool && !detected && !slot.own && (
          <Button size="lg" renderIcon={Add} onClick={onMount}>
            Mount spool
          </Button>
        )}
      </div>
    </Tile>
  );
}

function MountSpool({ machine, slot, onDone }: { machine: Machine; slot: Slot; onDone: () => void }) {
  const { spools, machines, tags, mount, mountOwn } = useProto();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [source, setSource] = useState<'stock' | 'own'>('stock');
  const [ownLabel, setOwnLabel] = useState('');
  const [ownMaterial, setOwnMaterial] = useState<string | null>(null);
  // What the printer reports for untagged filament in this slot: matching spools come first.
  const reported = tags.find((tag) => !tag.tag && tag.machineId === machine.id && tag.slotId === slot.id);
  const matches = (articleId: string) => {
    const article = articleOf(articleId);
    return Boolean(
      reported && article && article.material.startsWith(reported.material ?? '') && article.hex === reported.hex,
    );
  };
  const sameMaterial = (articleId: string) =>
    Boolean(reported && articleOf(articleId)?.material.startsWith(reported.material ?? ''));
  const mounted = new Set(machines.flatMap((item) => item.slots.map((s) => s.spoolId)));
  const needle = query.trim().toLowerCase();
  const free = spools
    .filter((spool) => !mounted.has(spool.id))
    .filter((spool) => `${spool.id} ${articleOf(spool.articleId)?.name ?? ''}`.toLowerCase().includes(needle))
    .sort(
      (a, b) =>
        Number(matches(b.articleId)) - Number(matches(a.articleId)) ||
        Number(sameMaterial(b.articleId)) - Number(sameMaterial(a.articleId)),
    );
  const materials = [...new Set(filamentArticles.map((article) => article.material))].map((name) => ({
    id: name,
    label: name,
  }));

  return (
    <div className="proto-page proto-wizard">
      <h1 className="tablet-identify__title">
        Mount a spool{' '}
        <span className="proto-manualrun__eyebrow">
          · {machine.name}, {slot.label}
        </span>
      </h1>
      {reported && (
        <p className="proto-slotcard__detail">
          The printer reports {reported.description} without a tag. Matching spools are listed first.
        </p>
      )}
      <ContentSwitcher
        size="lg"
        selectedIndex={source === 'stock' ? 0 : 1}
        onChange={({ name }) => setSource(name === 'own' ? 'own' : 'stock')}
      >
        <Switch name="stock" text="Makerspace spool" />
        <Switch name="own" text="Recipient’s own filament" />
      </ContentSwitcher>
      {source === 'own' ? (
        <div className="proto-form proto-form--wide">
          <TextInput
            id="mount-own-label"
            size="lg"
            labelText="Label"
            placeholder="For example PLA · Sunlu · red"
            value={ownLabel}
            onChange={(event) => setOwnLabel(event.target.value)}
          />
          <FuzzySelectField
            id="mount-own-material"
            titleText="Material"
            placeholder="Select a material"
            size="lg"
            options={materials}
            value={ownMaterial ?? reported?.material ?? null}
            onChange={setOwnMaterial}
          />
          <p className="cds--form__helper-text">
            Recorded for the runs on this slot, never booked from stock or charged.
          </p>
        </div>
      ) : (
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
                      <TableCell>
                        {spool.remainingG} g{' '}
                        {matches(spool.articleId) && (
                          <Tag type="green" size="sm">
                            Matches
                          </Tag>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        </div>
      )}
      <div className="proto-wizard__nav">
        <Button kind="secondary" size="xl" renderIcon={ArrowLeft} onClick={onDone}>
          Back
        </Button>
        <Button
          size="xl"
          renderIcon={Checkmark}
          disabled={source === 'own' ? !ownLabel.trim() && !ownMaterial && !reported : !chosen}
          onClick={() => {
            if (source === 'own') {
              mountOwn(machine.id, slot.id, {
                label: ownLabel.trim() || reported?.description || 'Own filament',
                material: ownMaterial ?? reported?.material ?? 'Filament',
              });
            } else if (chosen) {
              mount(machine.id, slot.id, chosen);
            }
            onDone();
          }}
        >
          {source === 'own' ? 'Mount own filament' : `Mount ${chosen ?? ''}`}
        </Button>
      </div>
    </div>
  );
}
