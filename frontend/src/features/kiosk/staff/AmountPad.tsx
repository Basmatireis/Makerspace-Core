import { useState } from 'react';
import { PinKeypad } from '../components/PinKeypad';
import { typeAmount } from './timeDigits';
import './amountPad.scss';

/** The amount typed so far, shown large above the kiosk's number pad with a decimal comma. */
export function AmountPad({
  label,
  digits,
  unit,
  decimal,
  helper,
  startsFresh = false,
  disabled = false,
  onChange,
}: {
  label: string;
  /** The typed text, with a comma for decimals. */
  digits: string;
  unit: string;
  decimal: boolean;
  helper?: string;
  /** The shown value is a suggestion: the first key replaces it instead of adding to it. */
  startsFresh?: boolean;
  /** The keys are inactive until the value has something to belong to. */
  disabled?: boolean;
  onChange: (digits: string) => void;
}) {
  const [fresh, setFresh] = useState(startsFresh);
  return (
    <div className="kiosk-staff-amountpad">
      <div className="kiosk-staff-amountpad__display" aria-live="polite">
        <span className="kiosk-staff-pad__label">{label}</span>
        <span className="kiosk-staff-pad__value">
          {digits || '0'} {unit}
        </span>
        {helper && <span className="cds--form__helper-text">{helper}</span>}
      </div>
      <PinKeypad
        label={`Number pad for ${label}`}
        decimal={decimal}
        disabled={disabled}
        onDigit={(key) => {
          onChange(typeAmount(fresh ? '' : digits, key));
          setFresh(false);
        }}
        onBackspace={() => {
          onChange(fresh ? '' : digits.slice(0, -1));
          setFresh(false);
        }}
        onClear={() => {
          onChange('');
          setFresh(false);
        }}
      />
    </div>
  );
}
