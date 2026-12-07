import { Button } from '@carbon/react';
import { useId } from 'react';
import { accentOf } from '../home/model';

const FALLBACK = '#6929c4';

/** The event colour: a free colour picker, or the automatic colour derived from the event id. */
export function ColorPicker({
  eventId,
  value,
  onChange,
}: {
  /** The event's id, for the automatic colour; absent while the event is being created. */
  eventId?: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const id = useId();
  const shown = value ?? (eventId ? accentOf(eventId) : FALLBACK);
  return (
    <div className="cds--form-item evl-color">
      <label htmlFor={id} className="cds--label">
        Colour
      </label>
      <div className="evl-color__row">
        <input id={id} type="color" value={shown} onChange={(change) => onChange(change.target.value.toLowerCase())} />
        <span className="evl-color__value">{value ?? 'Automatic'}</span>
        {value && (
          <Button kind="ghost" size="sm" onClick={() => onChange(null)}>
            Use automatic colour
          </Button>
        )}
      </div>
    </div>
  );
}
