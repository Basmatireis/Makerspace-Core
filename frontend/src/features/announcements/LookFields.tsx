import { useState } from 'react';
import { Button } from '@carbon/react';
import { Add, Image } from '@carbon/icons-react';
import { TONE_COLORS } from '../signage/announcementLook';
import { PickDialog } from '../media/PickDialog';
import { TONES, type Look } from './model';

/** One row: the colour of the tone, an own colour and a picture. The last two count on the website and the screens. */
export function LookFields({
  look,
  problem,
  onChange,
}: {
  look: Pick<Look, 'tone' | 'color' | 'imageId'>;
  problem?: string;
  onChange: (change: Partial<Pick<Look, 'tone' | 'color' | 'imageId'>>) => void;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <div>
      <div className="an-look" role="group" aria-label="Colour and image">
        {TONES.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={!look.color && look.tone === id}
            style={{ background: TONE_COLORS[id] }}
            onClick={() => onChange({ tone: id, color: null })}
          />
        ))}
        <label
          className={look.color ? 'an-own an-own--set' : 'an-own'}
          title="Own colour"
          style={look.color ? { background: look.color } : undefined}
        >
          {!look.color && <Add />}
          <input
            type="color"
            aria-label="Own colour"
            value={look.color ?? TONE_COLORS[look.tone]}
            onChange={(event) => onChange({ color: event.target.value })}
          />
        </label>
        <span>{look.color ? 'Own colour' : TONES.find(({ id }) => id === look.tone)?.label}</span>
        <Button
          kind="ghost"
          size="sm"
          renderIcon={Image}
          onClick={() => (look.imageId ? onChange({ imageId: null }) : setPicking(true))}
        >
          {look.imageId ? 'Remove image' : 'Add image'}
        </Button>
      </div>
      {problem && (
        <p className="an-error" role="alert">
          {problem}
        </p>
      )}
      {picking && (
        <PickDialog
          title="Background image"
          chosen={[]}
          onDone={([imageId]) => onChange({ imageId })}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}
