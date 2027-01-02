import { useRef, useState } from 'react';
import { Button, RadioTile, TileGroup } from '@carbon/react';
import type { ItemIcon } from '../../api/generated/models';
import { MachineArt } from './MachineArt';
import { ART_GROUPS, ART_LABELS } from './machineModel';

/** The drawing of a machine or place. Null follows the name, also when it changes later. */
export function IconField({
  value,
  suggested,
  first,
  onChange,
}: {
  value: ItemIcon | null;
  suggested: ItemIcon;
  /** Whose drawings come first. */
  first: 'machine' | 'place';
  onChange: (value: ItemIcon | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const shown = value ?? suggested;
  const groups = first === 'machine' ? ART_GROUPS : [...ART_GROUPS.slice(1), ART_GROUPS[0]];
  return (
    <div className="mc-icon" role="group" aria-labelledby="mc-icon-title">
      <p className="cds--label" id="mc-icon-title">
        Icon
      </p>
      <div className="mc-icon__now">
        <MachineArt art={shown} size={48} />
        <div>
          <p>{ART_LABELS[shown]}</p>
          <p className="mc-help">{value ? 'Chosen' : 'Suggested from the name'}</p>
        </div>
        <div className="mc-buttons">
          {value && (
            <Button
              kind="ghost"
              size="sm"
              onClick={() => {
                onChange(null);
                // This button goes away, and the focus with it.
                toggle.current?.focus();
              }}
            >
              Use suggestion
            </Button>
          )}
          <Button
            ref={toggle}
            kind="tertiary"
            size="sm"
            aria-expanded={open}
            aria-label={open ? 'Close icon selection' : 'Change icon'}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Close' : 'Change'}
          </Button>
        </div>
      </div>
      {open && (
        <div className="mc-icon__choices">
          {/* A click on the suggested icon, which is checked already, changes nothing for the radio but does choose it. */}
          {groups.map(({ title, arts }) => (
            <TileGroup
              key={title}
              legend={title}
              name={`mc-icon-${title}`}
              valueSelected={shown}
              onChange={(next) => onChange(next as ItemIcon)}
            >
              {arts.map((art) => (
                <RadioTile key={art} id={`mc-icon-${art}`} value={art} {...{ onClick: () => onChange(art) }}>
                  <MachineArt art={art} size={40} />
                  <span>{ART_LABELS[art]}</span>
                </RadioTile>
              ))}
            </TileGroup>
          ))}
        </div>
      )}
    </div>
  );
}
