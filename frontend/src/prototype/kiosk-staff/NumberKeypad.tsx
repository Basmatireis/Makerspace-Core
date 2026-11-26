import { Button } from '@carbon/react';
import { Erase } from '@carbon/icons-react';
import '../../features/kiosk/components/keypad.scss';

/**
 * The kiosk's on-screen digit keypad (PinKeypad's keys and look) with an optional decimal comma: then the last row
 * is comma, 0 and delete, and Clear spans a row of its own.
 */
export function NumberKeypad({
  label,
  decimal = false,
  onKey,
  onBackspace,
  onClear,
}: {
  label: string;
  decimal?: boolean;
  onKey: (key: string) => void;
  onBackspace: () => void;
  onClear: () => void;
}) {
  const clear = (
    <Button
      kind="ghost"
      className={
        decimal
          ? 'tablet-keypad__key tablet-keypad__key--small proto-keypad__wide'
          : 'tablet-keypad__key tablet-keypad__key--small'
      }
      onClick={onClear}
    >
      Clear
    </Button>
  );
  return (
    <div className="tablet-keypad" role="group" aria-label={label}>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
        <Button key={digit} kind="tertiary" className="tablet-keypad__key" onClick={() => onKey(digit)}>
          {digit}
        </Button>
      ))}
      {decimal ? (
        <Button kind="tertiary" className="tablet-keypad__key" onClick={() => onKey(',')}>
          ,
        </Button>
      ) : (
        clear
      )}
      <Button kind="tertiary" className="tablet-keypad__key" onClick={() => onKey('0')}>
        0
      </Button>
      <Button
        kind="ghost"
        className="tablet-keypad__key"
        hasIconOnly
        renderIcon={Erase}
        iconDescription="Delete last character"
        tooltipPosition="top"
        onClick={onBackspace}
      />
      {decimal && clear}
    </div>
  );
}
