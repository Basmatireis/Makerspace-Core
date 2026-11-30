import { ProgressBar } from '@carbon/react';
import type { TerminalStaffPrinter } from '../../../../api/generated/models';

const timeLeft = (minutes: number | null) => {
  if (minutes === null) return undefined;
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${String(minutes % 60).padStart(2, '0')} min left` : `${minutes} min left`;
};

/** A printer's state line: progress while it prints, ready, its error in red, or not connected. */
export function PrinterState({ printer, long = false }: { printer: TerminalStaffPrinter; long?: boolean }) {
  switch (printer.state) {
    case 'printing':
    case 'paused':
      return (
        <ProgressBar
          label={`${printer.state === 'paused' ? 'Paused at' : 'Printing'} ${printer.progressPercent ?? 0} %`}
          helperText={timeLeft(printer.remainingMinutes)}
          value={printer.progressPercent ?? 0}
          max={100}
          size="big"
        />
      );
    case 'error':
      return (
        <span className="kiosk-spools__statustext kiosk-spools__statustext--error">
          {printer.errorText ?? 'The printer reports an error.'}
        </span>
      );
    case 'offline':
      return (
        <span className="kiosk-spools__statustext">
          {long
            ? 'Not connected. Spools can still be mounted; the printer confirms them when it is back.'
            : 'Not connected.'}
        </span>
      );
    default:
      return <span className="kiosk-spools__statustext">Ready for the next print.</span>;
  }
}
