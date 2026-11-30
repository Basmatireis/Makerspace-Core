import { RadioTile, TileGroup } from '@carbon/react';
import { useState } from 'react';
import { PinKeypad } from '../components/PinKeypad';
import { digitsToClock } from './timeDigits';
import './amountPad.scss';

export interface TimePadField {
  id: string;
  label: string;
  /** Up to four digits, read as HHMM from the right ("930" is 09:30). */
  digits: string;
  /** How the value is shown: a clock time ("14:30") or a duration ("1 h 30 min"). */
  kind: 'clock' | 'duration';
  invalid?: string;
  onChange: (digits: string) => void;
  /** Called when another field becomes active, to settle this one's value. */
  onLeave?: () => void;
}

function shown(field: TimePadField) {
  const { hours, minutes } = digitsToClock(field.digits);
  return field.kind === 'clock'
    ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
    : `${hours} h ${String(minutes).padStart(2, '0')} min`;
}

/**
 * Time entry for the tablet: the fields are tiles, the tapped one is active, and the on-screen number pad types into
 * it. Time digits fill from the right like on a microwave, so 1-4-3-0 gives 14:30.
 */
export function TimePad({ name, fields }: { name: string; fields: TimePadField[] }) {
  const [activeId, setActiveId] = useState(fields[0]?.id ?? '');
  // Typing into a field replaces its default with the first digit instead of appending to it.
  const [fresh, setFresh] = useState(true);
  const active = fields.find((field) => field.id === activeId) ?? fields[0];

  return (
    <div className="kiosk-staff-pad">
      <TileGroup
        className="kiosk-staff-pad__fields"
        legend="Tap a field, then type the time"
        name={name}
        valueSelected={active?.id}
        onChange={(value) => {
          if (String(value) !== active?.id) active?.onLeave?.();
          setActiveId(String(value));
          setFresh(true);
        }}
      >
        {fields.map((field) => (
          <RadioTile key={field.id} id={`${name}-${field.id}`} value={field.id}>
            <span className="kiosk-staff-pad__label">{field.label}</span>
            <span className="kiosk-staff-pad__value">{shown(field)}</span>
            {field.invalid && <span className="kiosk-staff-error">{field.invalid}</span>}
          </RadioTile>
        ))}
      </TileGroup>
      {active && (
        <PinKeypad
          label={`Number pad for ${active.label}`}
          onDigit={(key) => {
            // Digits fill from the right and the last four count.
            active.onChange((fresh ? key : active.digits + key).slice(-4));
            setFresh(false);
          }}
          onBackspace={() => {
            active.onChange(active.digits.slice(0, -1));
            setFresh(false);
          }}
          onClear={() => {
            active.onChange('');
            setFresh(false);
          }}
        />
      )}
    </div>
  );
}
