import { useEffect, useId, useState } from 'react';
import { Button, ComposedModal, ModalBody, ModalFooter, ModalHeader, RadioTile, TileGroup } from '@carbon/react';
import type { WebsitePostPattern } from '../../api/generated/models';
import { useReturnFocus } from '../../app/useReturnFocus';
import { PatternSample, PatternView } from './PatternView';
import { GENERAL_PATTERNS, MACHINE_PATTERNS, patternHint, patternLabel } from './patterns';

type Props = {
  value: WebsitePostPattern | null;
  hex: string;
  onChange: (pattern: WebsitePostPattern | null) => void;
};

/** The pattern the website shows for a post without a picture, with the dialog to choose another. */
export function PatternField({ readOnly, ...props }: Props & { readOnly: boolean }) {
  const [choosing, setChoosing] = useState(false);
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId}>
      <p id={labelId} className="cds--label">
        Pattern
      </p>
      <div className="ws-pattern-field">
        {props.value && <PatternSample pattern={props.value} hex={props.hex} />}
        <span>{patternLabel(props.value)}</span>
        {!readOnly && (
          <Button kind="tertiary" size="md" aria-haspopup="dialog" onClick={() => setChoosing(true)}>
            Choose pattern
          </Button>
        )}
      </div>
      {choosing && <PatternDialog {...props} onClose={() => setChoosing(false)} />}
    </div>
  );
}

const AUTOMATIC = 'automatic';
const GROUPS: { legend: string; patterns: readonly (WebsitePostPattern | null)[] }[] = [
  { legend: 'General', patterns: [null, ...GENERAL_PATTERNS] },
  { legend: 'One machine stands out', patterns: MACHINE_PATTERNS },
];
const tileId = (pattern: WebsitePostPattern | null) => `post-pattern-${pattern ?? AUTOMATIC}`;

function PatternDialog({ value, hex, onChange, onClose }: Props & { onClose: () => void }) {
  useReturnFocus();
  const [picked, setPicked] = useState(value);
  useEffect(() => {
    // The current choice can be far down the list.
    document.getElementById(tileId(value))?.closest('.ws-choices')?.scrollIntoView?.({ block: 'nearest' });
  }, [value]);
  return (
    <ComposedModal open size="lg" onClose={onClose}>
      <ModalHeader title="Choose a pattern" />
      <ModalBody hasScrollingContent aria-label="Patterns">
        <div className="ws-chooser">
          <figure className="ws-chooser__preview">
            <PatternView pattern={picked} hex={hex} />
            <figcaption aria-live="polite">
              <strong>{patternLabel(picked)}</strong>
              <span className="ws-secondary">{patternHint(picked)}</span>
            </figcaption>
          </figure>
          <div className="ws-stack">
            {GROUPS.map(({ legend, patterns }) => (
              <TileGroup
                key={legend}
                className="ws-choices"
                legend={legend}
                name="post-pattern"
                valueSelected={picked ?? AUTOMATIC}
                onChange={(next) => setPicked(next === AUTOMATIC ? null : (next as WebsitePostPattern))}
              >
                {patterns.map((pattern) => (
                  <RadioTile key={tileId(pattern)} id={tileId(pattern)} value={pattern ?? AUTOMATIC}>
                    {pattern ? (
                      <PatternSample pattern={pattern} hex={hex} />
                    ) : (
                      <span aria-hidden="true" className="ws-sample ws-sample--automatic">
                        By title
                      </span>
                    )}
                    <span className="ws-choices__label">{patternLabel(pattern)}</span>
                  </RadioTile>
                ))}
              </TileGroup>
            ))}
          </div>
        </div>
      </ModalBody>
      <ModalFooter>
        <Button kind="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          onClick={() => {
            if (picked !== value) onChange(picked);
            onClose();
          }}
        >
          Use pattern
        </Button>
      </ModalFooter>
    </ComposedModal>
  );
}
