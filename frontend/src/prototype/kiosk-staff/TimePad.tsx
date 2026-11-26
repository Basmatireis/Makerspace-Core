import { RadioTile, TileGroup } from '@carbon/react';
import { useState, type ReactNode } from 'react';
import { NumberKeypad } from './NumberKeypad';
import { digitsToClock } from './timeDigits';

export interface TimePadField {
  id: string;
  label: string;
  /** Up to four digits, read as HHMM from the right ("930" is 09:30). */
  digits: string;
  /** How the value is shown: a clock time ("14:30") or a duration ("1 h 30 min"). */
  kind: 'clock' | 'duration';
  helper?: string;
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
 * it. Time digits fill from the right like on a microwave, so 1-4-3-0 gives 14:30; amounts are typed as usual.
 */
export function TimePad({
  name,
  fields,
  legend = 'Tap a field, then type the time',
  children,
}: {
  name: string;
  fields: TimePadField[];
  legend?: string;
  /** More content under the fields, left of the number pad. */
  children?: ReactNode;
}) {
  const [activeId, setActiveId] = useState(fields[0]?.id ?? '');
  // Typing into a field replaces its default with the first digit instead of appending to it.
  const [fresh, setFresh] = useState(true);
  const active = fields.find((field) => field.id === activeId) ?? fields[0];

  return (
    <div className="proto-timepad">
      <div className="proto-timepad__left">
        <TileGroup
          className="proto-timepad__fields"
          legend={legend}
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
              <span className="proto-timepad__label">{field.label}</span>
              <span className="proto-timepad__value">{shown(field)}</span>
              {field.helper && <span className="cds--form__helper-text">{field.helper}</span>}
              {field.invalid && <span className="proto-error">{field.invalid}</span>}
            </RadioTile>
          ))}
        </TileGroup>
        {children}
      </div>
      {active && (
        <NumberKeypad
          label={`Number pad for ${active.label}`}
          onKey={(key) => {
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
