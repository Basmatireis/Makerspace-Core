import { useState } from 'react';
import { NumberKeypad } from './NumberKeypad';

/** Adds a key to a typed amount: at most six digits before and two after the decimal comma, no leading zeros. */
function typed(current: string, key: string) {
  const next = key === ',' ? (current.includes(',') ? current : `${current || '0'},`) : current + key;
  const [whole = '', fraction] = next.split(',');
  if (whole.length > 6 || (fraction !== undefined && fraction.length > 2)) return current;
  return next.replace(/^0+(?=\d)/, '');
}

/** The amount typed so far, shown large above the kiosk's number pad with a decimal comma. */
export function AmountPad({
  label,
  digits,
  unit,
  decimal,
  helper,
  startsFresh = false,
  onChange,
}: {
  /** The shown value is a suggestion: the first key replaces it instead of adding to it. */
  startsFresh?: boolean;
  label: string;
  /** The typed text, with a comma for decimals. */
  digits: string;
  unit: string;
  decimal: boolean;
  helper?: string;
  onChange: (digits: string) => void;
}) {
  const [fresh, setFresh] = useState(startsFresh);
  const type = (key: string) => {
    onChange(typed(fresh ? '' : digits, key));
    setFresh(false);
  };
  return (
    <div className="proto-amountpad">
      <div className="proto-amountpad__display" aria-live="polite">
        <span className="proto-timepad__label">{label}</span>
        <span className="proto-timepad__value">
          {digits || '0'} {unit}
        </span>
        {helper && <span className="cds--form__helper-text">{helper}</span>}
      </div>
      <NumberKeypad
        label={`Number pad for ${label}`}
        decimal={decimal}
        onKey={type}
        onBackspace={() => {
          onChange(fresh ? '' : digits.slice(0, -1));
          setFresh(false);
        }}
        onClear={() => onChange('')}
      />
    </div>
  );
}
