import { useState } from 'react';
import { Button } from '@carbon/react';
import { Image, TrashCan, Video } from '@carbon/icons-react';
import { useLibrary } from './library';
import { Thumb } from './parts';
import { PickDialog } from './PickDialog';

/** A form field for one image or video of Media: shows what is chosen and opens the pick dialog. `value` is its id. */
export function MediaPicker({
  id,
  labelText,
  kind,
  value,
  onChange,
  allowNone = false,
  helperText,
}: {
  id: string;
  labelText: string;
  kind: 'image' | 'video';
  value: string | null;
  onChange: (id: string | null) => void;
  allowNone?: boolean;
  helperText?: string;
}) {
  const { query, library } = useLibrary();
  const [open, setOpen] = useState(false);
  const item = library.items.find((entry) => entry.id === value);
  const noun = kind === 'image' ? 'picture' : 'video';
  return (
    <div className="md-field" role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className="cds--label">
        {labelText}
      </span>
      {item && (
        <div className="md-field__chosen">
          <Thumb item={item} />
          <span>{item.name}</span>
        </div>
      )}
      {value && !item && query.isSuccess && (
        <p className="md-error" role="alert">
          This media no longer exists. Choose another.
        </p>
      )}
      <div className="md-field__actions">
        <Button
          id={id}
          kind="tertiary"
          size="sm"
          renderIcon={kind === 'image' ? Image : Video}
          onClick={() => setOpen(true)}
        >
          {value ? `Change ${noun}` : `Choose ${noun}`}
        </Button>
        {allowNone && value && (
          <Button kind="ghost" size="sm" renderIcon={TrashCan} onClick={() => onChange(null)}>
            Remove
          </Button>
        )}
      </div>
      {helperText && <p className="cds--form__helper-text">{helperText}</p>}
      {open && (
        <PickDialog
          title={labelText}
          kind={kind}
          chosen={value ? [value] : []}
          onDone={([chosen]) => onChange(chosen)}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
