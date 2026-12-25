import { useState } from 'react';
import { Button, Modal, RadioButton, RadioButtonGroup } from '@carbon/react';
import { useNotify } from '../src/app/toasts';
import type { Machine, Slot } from './model';
import { useStore } from './store';

const SHELF: [string, string, number][] = [['PLA Basic Yellow', '#f4ee2a', 1000], ['PLA Basic Gray', '#8e9089', 610], ['PETG HF Red', '#bc0900', 820], ['TPU for AMS Black', '#111111', 440]];
const FULL = 1000;

/** The spools as they sit in the printer. A click changes or removes one. */
export function Slots({ machine }: { machine: Machine }) {
  const { edit } = useStore();
  const notify = useNotify();
  const [slot, setSlot] = useState<Slot | null>(null);
  const [choice, setChoice] = useState('');
  const put = (value: Partial<Slot>) => {
    edit(machine.id, (m) => ({ slots: m.slots!.map((s) => (s.name === slot!.name ? { name: s.name, spool: null, ...value } : s)) }));
    notify({ kind: 'success', title: value.spool ? 'Spool mounted' : 'Slot emptied' });
    setSlot(null);
  };
  return (
    <>
      <ul className="mc-slots">
        {machine.slots!.map((s) => {
          const low = s.spool && (s.grams ?? 0) < 100;
          return (
            <li key={s.name}>
              <button type="button" onClick={() => { setSlot(s); setChoice(''); }} aria-label={`Slot ${s.name}: ${s.spool ?? 'empty'}`}>
                <span className="mc-slot"><i style={{ blockSize: `${((s.grams ?? 0) / FULL) * 100}%`, background: s.color }} /><b>{s.name}</b></span>
                <span>{s.spool ?? 'Empty'}</span>
                {s.spool && <small className={low ? 'mc-late' : ''}>{s.grams} g{low && ' left'}</small>}
              </button>
            </li>
          );
        })}
      </ul>
      {slot && (
        <Modal open size="sm" modalLabel={machine.name} modalHeading={`Slot ${slot.name}`} primaryButtonText="Mount" secondaryButtonText="Cancel" primaryButtonDisabled={!choice} onRequestClose={() => setSlot(null)} onRequestSubmit={() => { const [spool, color, grams] = SHELF.find((s) => s[0] === choice)!; put({ spool, color, grams }); }}>
          {slot.spool && <p className="mc-between"><span>{slot.spool}, {slot.grams} g</span><Button kind="ghost" size="sm" onClick={() => put({})}>Take it out</Button></p>}
          <RadioButtonGroup legendText="Mount from the shelf" name="spool" orientation="vertical" valueSelected={choice} onChange={(value) => setChoice(String(value))}>
            {SHELF.map(([name, , grams]) => <RadioButton key={name} id={`spool-${name}`} value={name} labelText={`${name}, ${grams} g`} />)}
          </RadioButtonGroup>
        </Modal>
      )}
    </>
  );
}
