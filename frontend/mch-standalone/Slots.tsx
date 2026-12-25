import { useState } from 'react';
import { Button, Link as CarbonLink, NumberInput, OverflowMenu, OverflowMenuItem, RadioButton, RadioButtonGroup, Search, Stack, TextInput } from '@carbon/react';
import { CheckmarkFilled, CircleDash, TagGroup, WarningAltFilled } from '@carbon/icons-react';
import { useNotify } from '../src/app/toasts';
import { colorsClearlyDiffer } from '../src/features/machinelogbook/colors';
import { ColorSwatch } from '../src/features/machinelogbook/components/inventoryShared';
import { Dialog } from './Dialog';
import type { Machine, Seen, Slot } from './model';
import { Bar, Rows } from './parts';
import { useStore } from './store';
import '../src/features/machinelogbook/styles/inventory.scss';

type Spool = { id: string; name: string; color: string; grams: number; where: string; tag?: string };
const SHELF: Spool[] = [
  { id: 'S-0142', name: 'PLA Basic Yellow', color: '#f4ee2a', grams: 1000, where: 'Shelf A2', tag: '04:7C:11:D0' },
  { id: 'S-0138', name: 'PLA Basic Gray', color: '#8e9089', grams: 610, where: 'Shelf A2', tag: '04:18:5E:A2' },
  { id: 'S-0129', name: 'PLA Matte Ivory', color: '#f3efe2', grams: 380, where: 'Shelf A3' },
  { id: 'S-0151', name: 'PETG HF Red', color: '#bc0900', grams: 820, where: 'Shelf B1', tag: '04:E2:90:3B' },
  { id: 'S-0117', name: 'PETG HF Blue', color: '#002e96', grams: 1000, where: 'Shelf B1' },
  { id: 'S-0098', name: 'TPU for AMS Black', color: '#111111', grams: 440, where: 'Dry box' },
];
const FULL = 1000;
const LOW = 100;
const EMPTY_SPOOL = 250;

type Check = { tone: 'ok' | 'warn' | 'none'; text: string };
/** What the printer reads against a spool: the tag decides, without one the material and the colour. */
function compare(seen: Seen, spool: { id?: string; name: string; color: string }): Check {
  if (seen.spool && seen.spool === spool.id) return { tone: 'ok', text: 'Matches' };
  const material = seen.name.split(' ')[0] === spool.name.split(' ')[0];
  if (!material) return { tone: 'warn', text: 'Other material' };
  if (colorsClearlyDiffer(seen.color, spool.color)) return { tone: 'warn', text: 'Other colour' };
  return seen.spool ? { tone: 'warn', text: 'Other spool' } : { tone: 'ok', text: 'Matches' };
}
function checkOf(m: Machine, s: Slot): Check | null {
  if (m.connection !== 'online') return s.spool ? { tone: 'none', text: 'Not checked' } : null;
  if (s.customer) return { tone: 'none', text: 'Not checked' };
  if (!s.seen) return s.spool ? { tone: 'warn', text: 'Nothing loaded' } : null;
  if (!s.spool) return { tone: 'warn', text: s.seen.tag && !s.seen.spool ? 'New tag' : 'Not mounted' };
  return compare(s.seen, { id: s.id, name: s.spool, color: s.color! });
}
const Match = ({ check }: { check: Check | null }) => check && (
  <span className={`mc-status mc-status--${check.tone === 'ok' ? 'free' : check.tone === 'warn' ? 'limits' : 'none'}`}>
    {check.tone === 'ok' ? <CheckmarkFilled aria-hidden="true" /> : check.tone === 'warn' ? <WarningAltFilled aria-hidden="true" /> : <CircleDash aria-hidden="true" />}{check.text}
  </span>
);
const Tag = ({ tag }: { tag?: string }) => (tag ? <small className="mc-nfc" title="NFC tag"><TagGroup size={16} aria-label="Tag" />{tag}</small> : <small>No tag</small>);
const Filament = ({ name, color, children }: { name: string; color?: string; children?: React.ReactNode }) => (
  <span className="mc-filament"><ColorSwatch hex={color} name={name} /><span className="mc-lines"><span>{name}</span>{children}</span></span>
);
const Grams = ({ grams }: { grams: number }) => <span className="mc-grams">{grams < LOW && <WarningAltFilled aria-label="Nearly empty" />}{grams} g</span>;

type Open = { slot: Slot; what: 'mount' | 'register' | 'weigh' };
/** What the printer reads next to what is mounted in Core, slot by slot. Whether both fit is only said where they do not. */
export function Slots({ machine: m, short }: { machine: Machine; short?: boolean }) {
  const { edit } = useStore();
  const notify = useNotify();
  const [open, setOpen] = useState<Open | null>(null);
  const change = (slot: Slot, value: Partial<Slot>, title: string) => {
    edit(m.id, (now) => ({ slots: now.slots!.map((s) => (s.name === slot.name ? { ...s, ...value } : s)) }));
    notify({ kind: 'success', title, subtitle: `${m.name}, slot ${slot.name}` });
    setOpen(null);
  };
  const nothing = { spool: null, id: undefined, color: undefined, grams: undefined, tag: undefined, customer: undefined };
  const mount = (slot: Slot, s: Spool) => change(slot, { ...nothing, spool: s.name, id: s.id, color: s.color, grams: s.grams, tag: s.tag }, `${s.id} mounted`);

  if (short)
    return (
      <ul className="mc-slots">
        {m.slots!.map((s) => {
          const check = checkOf(m, s);
          const shown = s.spool ? s : s.seen;
          return (
            <li key={s.name}>
              <span className="mc-quiet">{s.name}</span>
              {shown ? <Filament name={s.spool ?? s.seen!.name} color={shown.color}>{check?.tone === 'warn' && <small><Match check={check} /></small>}</Filament> : <span className="mc-quiet">Empty</span>}
              {s.grams !== undefined && <Grams grams={s.grams} />}
            </li>
          );
        })}
      </ul>
    );

  const known = (s: Slot) => SHELF.find((x) => x.id === s.seen?.spool);
  const isNew = (s: Slot) => m.connection === 'online' && Boolean(s.seen?.tag && !s.seen.spool);
  /** One button for what comes next in this slot; everything else is in its menu. */
  const main = (s: Slot) => {
    if (s.spool) return <Button kind="ghost" size="sm" onClick={() => change(s, nothing, s.id ? `${s.id} unmounted` : 'Unmounted')}>Unmount</Button>;
    if (isNew(s)) return <Button kind="ghost" size="sm" onClick={() => setOpen({ slot: s, what: 'register' })}>Register</Button>;
    return <Button kind="ghost" size="sm" onClick={() => setOpen({ slot: s, what: 'mount' })}>Mount</Button>;
  };
  const more = (s: Slot) => {
    const spool = known(s);
    const items: [string, () => void, unknown][] = [
      [`Use ${spool?.id}`, () => mount(s, spool!), s.spool && spool && checkOf(m, s)?.tone === 'warn'],
      [s.spool ? 'Change spool' : 'Mount from storage', () => setOpen({ slot: s, what: 'mount' }), s.spool || isNew(s)],
      ['Register new tag', () => setOpen({ slot: s, what: 'register' }), s.spool && isNew(s)],
      ['Link tag to this spool', () => change(s, { tag: s.seen!.tag, seen: { ...s.seen!, spool: s.id } }, `Tag linked to ${s.id}`), s.id && !s.tag && isNew(s)],
      ['Weigh', () => setOpen({ slot: s, what: 'weigh' }), s.spool && !s.customer],
      ['Customer filament', () => change(s, { ...nothing, customer: true, spool: s.seen?.name ?? 'Own filament', color: s.seen?.color }, 'Customer filament mounted'), !s.spool],
    ];
    return items.filter(([, , fits]) => fits).map(([text, onClick]) => <OverflowMenuItem key={text} itemText={text} onClick={onClick} />);
  };
  return (
    <>
      <Rows size="lg" label="Filament" groups={[{ rows: m.slots!.map((s) => ({ id: s.name, slot: s })) }]} cols={[
        { header: 'Slot', className: 'mc-c-slot', cell: ({ slot: s }) => s.name },
        { header: 'Printer reads', className: 'mc-c-seen', cell: ({ slot: s }) => m.connection !== 'online' ? <span className="mc-quiet">{m.connection ? 'Offline' : 'Not connected'}</span> : s.seen ? <Filament name={s.seen.name} color={s.seen.color}><Tag tag={s.seen.tag} /></Filament> : <span className="mc-quiet">Empty</span> },
        { header: 'Mounted spool', cell: ({ slot: s }) => s.customer ? <Filament name={s.spool!} color={s.color}><small>Customer filament, not from stock</small></Filament> : s.spool ? <Filament name={s.spool} color={s.color}><span className="mc-spoolline"><CarbonLink size="sm" href="#" onClick={(event: React.MouseEvent) => event.preventDefault()}>{s.id}</CarbonLink>{checkOf(m, s)?.tone === 'warn' && <small><Match check={checkOf(m, s)} /></small>}</span></Filament> : <><span className="mc-quiet">None</span>{isNew(s) && <small className="mj-show-narrow">, new tag {s.seen!.tag}</small>}</> },
        { header: 'Remaining', className: 'mc-c-left', cell: ({ slot: s }) => s.grams !== undefined && <span className="mc-left"><Grams grams={s.grams} /><Bar share={s.grams / FULL} label={`${s.spool}, remaining`} /></span> },
        { header: 'Action', className: 'mc-c-slotact', cell: ({ slot: s }) => (
            <span className="mc-slotact">
              {main(s)}
              <OverflowMenu size="sm" flipped aria-label={`More for slot ${s.name}`} iconDescription="More">{more(s)}</OverflowMenu>
            </span>
          ) },
      ]} />
      {open?.what === 'mount' && <MountDialog machine={m} slot={open.slot} onMount={(s) => mount(open.slot, s)} onClose={() => setOpen(null)} />}
      {open?.what === 'register' && <RegisterDialog machine={m} slot={open.slot} onClose={() => setOpen(null)} onSave={(name, grams) => change(open.slot, { ...nothing, spool: name, id: 'S-0156', color: open.slot.seen!.color, grams, tag: open.slot.seen!.tag, seen: { ...open.slot.seen!, spool: 'S-0156' } }, 'S-0156 registered and mounted')} />}
      {open?.what === 'weigh' && <WeighDialog machine={m} slot={open.slot} onClose={() => setOpen(null)} onSave={(grams) => change(open.slot, { grams }, `${open.slot.id} weighed`)} />}
    </>
  );
}

/** The spools in storage, those that fit what the printer reads first. Every row says whether it fits. */
function MountDialog({ machine: m, slot, onMount, onClose }: { machine: Machine; slot: Slot; onMount: (spool: Spool) => void; onClose: () => void }) {
  const seen = m.connection === 'online' ? slot.seen : undefined;
  const fits = (s: Spool) => seen && compare(seen, s);
  const rank = (s: Spool) => { const check = fits(s); return !check || check.tone === 'ok' ? 0 : check.text === 'Other material' ? 2 : 1; };
  const [choice, setChoice] = useState(SHELF.find((s) => s.id === seen?.spool)?.id ?? '');
  const [query, setQuery] = useState('');
  const found = SHELF.filter((s) => s.id !== slot.id && `${s.id} ${s.name} ${s.where} ${s.tag ?? ''}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => rank(a) - rank(b));
  return (
    <Dialog open size="sm" modalLabel={m.name} modalHeading={slot.spool ? `Change spool in slot ${slot.name}` : `Mount spool in slot ${slot.name}`} primaryButtonText="Mount" secondaryButtonText="Cancel" primaryButtonDisabled={!choice} onRequestClose={onClose} onRequestSubmit={() => onMount(SHELF.find((x) => x.id === choice)!)}>
      <Stack gap={6}>
        {seen && <div className="mc-reads"><span className="mc-quiet">Printer reads</span><Filament name={seen.name} color={seen.color}><Tag tag={seen.tag} /></Filament></div>}
        <Search size="lg" labelText="Search spools" placeholder="Number, material, colour or tag" value={query} onChange={(event) => setQuery(event.target.value)} />
        <RadioButtonGroup className="mc-shelf" legendText="In storage" name="spool" orientation="vertical" valueSelected={choice} onChange={(value) => setChoice(String(value))}>
          {found.map((s) => <RadioButton key={s.id} id={s.id} value={s.id} labelText={<span className="mc-shelf__row"><Filament name={s.name} color={s.color}><small>{s.id}, {s.where}, {s.grams} g</small></Filament><Match check={fits(s) ?? null} /></span>} />)}
        </RadioButtonGroup>
        {!found.length && <p className="mc-quiet">Nothing found.</p>}
      </Stack>
    </Dialog>
  );
}

function RegisterDialog({ machine: m, slot, onSave, onClose }: { machine: Machine; slot: Slot; onSave: (name: string, grams: number) => void; onClose: () => void }) {
  const [name, setName] = useState(slot.seen!.name);
  const [grams, setGrams] = useState(FULL);
  return (
    <Dialog open size="sm" modalLabel={`${m.name}, slot ${slot.name}`} modalHeading="Register spool" primaryButtonText="Register and mount" secondaryButtonText="Cancel" primaryButtonDisabled={!name.trim() || grams <= 0} onRequestClose={onClose} onRequestSubmit={() => onSave(name.trim(), grams)}>
      <Stack gap={6}>
        <div className="mc-reads"><span className="mc-quiet">Printer reads</span><Filament name={slot.seen!.name} color={slot.seen!.color}><Tag tag={slot.seen!.tag} /></Filament></div>
        <TextInput id="reg-name" labelText="Article" helperText="Filled in from the tag" value={name} onChange={(event) => setName(event.target.value)} />
        <NumberInput id="reg-grams" label="Filament on the spool (g)" min={0} step={10} value={grams} onChange={(_, state) => setGrams(Number(state.value))} />
      </Stack>
    </Dialog>
  );
}

function WeighDialog({ machine: m, slot, onSave, onClose }: { machine: Machine; slot: Slot; onSave: (grams: number) => void; onClose: () => void }) {
  const [scale, setScale] = useState((slot.grams ?? 0) + EMPTY_SPOOL);
  const left = Math.max(0, scale - EMPTY_SPOOL);
  return (
    <Dialog open size="sm" modalLabel={`${m.name}, slot ${slot.name}`} modalHeading={`Weigh ${slot.id}`} primaryButtonText="Save" secondaryButtonText="Cancel" onRequestClose={onClose} onRequestSubmit={() => onSave(left)}>
      <NumberInput id="weigh" label="Weight on the scale (g)" helperText={`${left} g filament, without ${EMPTY_SPOOL} g for the empty spool`} min={0} step={10} value={scale} onChange={(_, state) => setScale(Number(state.value))} />
    </Dialog>
  );
}
