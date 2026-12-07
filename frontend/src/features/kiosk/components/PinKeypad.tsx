import { Button } from '@carbon/react';
import { Erase } from '@carbon/icons-react';
import './keypad.scss';

/**
 * The kiosk's on-screen digit keypad. With `decimal` it also types a decimal comma: then the last row is comma, 0 and
 * delete, and Clear spans a row of its own.
 */
export function PinKeypad({
  onDigit,
  onBackspace,
  onClear,
  label = 'PIN keypad',
  decimal = false,
  disabled = false,
}: {
  /** A digit, or ',' with `decimal`. */
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  label?: string;
  decimal?: boolean;
  /** All keys inactive, for example until the value they type has something to belong to. */
  disabled?: boolean;
}) {
  const clear = (
    <Button
      kind="ghost"
      className={
        decimal
          ? 'tablet-keypad__key tablet-keypad__key--small tablet-keypad__key--wide'
          : 'tablet-keypad__key tablet-keypad__key--small'
      }
      disabled={disabled}
      onClick={onClear}
    >
      Clear
    </Button>
  );
  return (
    <div className="tablet-keypad" role="group" aria-label={label}>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
        <Button
          key={digit}
          kind="tertiary"
          className="tablet-keypad__key"
          disabled={disabled}
          onClick={() => onDigit(digit)}
        >
          {digit}
        </Button>
      ))}
      {decimal ? (
        <Button kind="tertiary" className="tablet-keypad__key" disabled={disabled} onClick={() => onDigit(',')}>
          ,
        </Button>
      ) : (
        clear
      )}
      <Button kind="tertiary" className="tablet-keypad__key" disabled={disabled} onClick={() => onDigit('0')}>
        0
      </Button>
      <Button
        kind="ghost"
        className="tablet-keypad__key"
        hasIconOnly
        renderIcon={Erase}
        iconDescription={decimal ? 'Delete last character' : 'Delete last digit'}
        tooltipPosition="top"
        disabled={disabled}
        onClick={onBackspace}
      />
      {decimal && clear}
    </div>
  );
}
