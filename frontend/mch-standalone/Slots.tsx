import { useState } from 'react';
import { Button, RadioButton, RadioButtonGroup, Search, Stack } from '@carbon/react';
import { WarningAltFilled } from '@carbon/icons-react';
import { useNotify } from '../src/app/toasts';
import { Dialog } from './Dialog';
import { ColorSwatch } from '../src/features/machinelogbook/components/inventoryShared';
import type { Machine, Slot } from './model';
import { Bar, Rows } from './parts';
import { useStore } from './store';
import '../src/features/machinelogbook/styles/inventory.scss';

type Spool = { id: string; name: string; color: string; grams: number; where: string };
const SHELF: Spool[] = [
  { id: 'S-0142', name: 'PLA Basic Yellow', color: '#f4ee2a', grams: 1000, where: 'Shelf A2' },
  { id: 'S-0138', name: 'PLA Basic Gray', color: '#8e9089', grams: 610, where: 'Shelf A2' },
  { id: 'S-0129', name: 'PLA Matte Ivory', color: '#f3efe2', grams: 380, where: 'Shelf A3' },
  { id: 'S-0151', name: 'PETG HF Red', color: '#bc0900', grams: 820, where: 'Shelf B1' },
  { id: 'S-0117', name: 'PETG HF Blue', color: '#002e96', grams: 1000, where: 'Shelf B1' },
  { id: 'S-0098', name: 'TPU for AMS Black', color: '#111111', grams: 440, where: 'Dry box' },
];
const FULL = 1000;
const LOW = 100;
const Filament = ({ slot }: { slot: Slot }) => (slot.spool ? <span className="mc-filament"><ColorSwatch hex={slot.color} name={slot.spool} />{slot.spool}</span> : <span className="mc-quiet">Empty</span>);
const Left = ({ slot }: { slot: Slot }) => (slot.spool ? <span className="mc-grams">{slot.grams! < LOW && <WarningAltFilled aria-label="Nearly empty" />}{slot.grams} g</span> : null);

/** Which filament is in which slot. Short in the side panel, with the change button on the page. */
export function Slots({ machine, short }: { machine: Machine; short?: boolean }) {
  const { edit } = useStore();
  const notify = useNotify();
  const [slot, setSlot] = useState<Slot | null>(null);
  const [choice, setChoice] = useState('');
  const [query, setQuery] = useState('');
  if (short) return <ul className="mc-slots">{machine.slots!.map((s) => <li key={s.name}><span className="mc-quiet">{s.name}</span><Filament slot={s} /><Left slot={s} /></li>)}</ul>;
  const put = (value: Partial<Slot>) => {
    edit(machine.id, (m) => ({ slots: m.slots!.map((s) => (s.name === slot!.name ? { name: s.name, spool: null, ...value } : s)) }));
    notify({ kind: 'success', title: value.spool ? 'Spool mounted' : 'Spool taken out' });
    setSlot(null);
  };
  const found = SHELF.filter((s) => `${s.id} ${s.name} ${s.where}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      <Rows size="lg" label="Filament" groups={[{ rows: machine.slots!.map((s) => ({ ...s, id: s.name })) }]} cols={[
        { header: 'Slot', className: 'mc-c-slot', cell: (s) => s.name },
        { header: 'Filament', cell: (s) => <Filament slot={s} /> },
        { header: 'Remaining', className: 'mc-c-left', cell: (s) => s.spool && <span className="mc-left"><Left slot={s} /><Bar share={s.grams! / FULL} label={`${s.spool}, left`} /></span> },
        { header: 'Action', className: 'mc-c-act', cell: (s) => <Button kind="ghost" size="sm" onClick={() => { setSlot(s); setChoice(''); setQuery(''); }}>{s.spool ? 'Change' : 'Mount'}</Button> },
      ]} />
      {slot && (
        <Dialog open size="sm" modalLabel={machine.name} modalHeading={slot.spool ? `Change spool in slot ${slot.name}` : `Mount spool in slot ${slot.name}`} primaryButtonText="Mount" secondaryButtonText="Cancel" primaryButtonDisabled={!choice} onRequestClose={() => setSlot(null)} onRequestSubmit={() => { const s = SHELF.find((x) => x.id === choice)!; put({ spool: s.name, color: s.color, grams: s.grams }); }}>
          <Stack gap={6}>
            {slot.spool && <div className="mc-between"><span className="mc-filament"><Filament slot={slot} /> <Left slot={slot} /></span><Button kind="ghost" size="sm" onClick={() => put({})}>Take it out</Button></div>}
            <Search size="lg" labelText="Search spools" placeholder="Number, material or colour" value={query} onChange={(event) => setQuery(event.target.value)} />
            <RadioButtonGroup className="mc-shelf" legendText="In storage" name="spool" orientation="vertical" valueSelected={choice} onChange={(value) => setChoice(String(value))}>
              {found.map((s) => <RadioButton key={s.id} id={s.id} value={s.id} labelText={<span className="mc-shelf__row"><ColorSwatch hex={s.color} name={s.name} /><span>{s.name}<small>{s.id}, {s.where}</small></span><span>{s.grams} g</span></span>} />)}
            </RadioButtonGroup>
            {!found.length && <p className="mc-quiet">Nothing found.</p>}
          </Stack>
        </Dialog>
      )}
    </>
  );
}
