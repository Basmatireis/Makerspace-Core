import type { EventColor } from '../../../api/generated/models';
import { EVENT_COLORS, accentOf } from '../home/model';

const NAMES: Record<EventColor, string> = {
  purple: 'Purple',
  cyan: 'Cyan',
  teal: 'Teal',
  magenta: 'Magenta',
  green: 'Green',
  blue: 'Blue',
  pink: 'Pink',
  yellow: 'Yellow',
  red: 'Red',
};

/** Colour swatches for an event; "Automatic" keeps the colour derived from the event id. */
export function ColorPicker({
  eventId,
  value,
  onChange,
}: {
  /** The event's id, for the automatic colour; absent while the event is being created. */
  eventId?: string;
  value: EventColor | null;
  onChange: (value: EventColor | null) => void;
}) {
  const options: { key: EventColor | null; label: string; color: string }[] = [
    { key: null, label: 'Automatic', color: eventId ? accentOf(eventId) : 'transparent' },
    ...(Object.keys(EVENT_COLORS) as EventColor[]).map((key) => ({
      key,
      label: NAMES[key],
      color: EVENT_COLORS[key],
    })),
  ];
  return (
    <fieldset className="cds--fieldset evl-swatches">
      <legend className="cds--label">Colour</legend>
      {options.map((option) => (
        <button
          key={option.key ?? 'auto'}
          type="button"
          className={`evl-swatch${option.key === null ? ' evl-swatch--auto' : ''}${value === option.key ? ' is-selected' : ''}`}
          style={{ background: option.color }}
          aria-label={option.label}
          aria-pressed={value === option.key}
          title={option.label}
          onClick={() => onChange(option.key)}
        />
      ))}
    </fieldset>
  );
}
