import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, RadioTile, TileGroup } from '@carbon/react';
import type { CompetencyIcon, EventDrawing } from '../../api/generated/models';
import { DRAWING_LABELS, DRAWINGS, drawingUrl } from '../events/drawings';
import { CompetencyIconView } from './CompetencyIconView';
import { ICON_LABELS, ICONS, suggestedLook } from './competencyLook';
import './competencyLook.scss';

const SUGGESTED = 'suggested';

function DrawingView({ drawing }: { drawing: EventDrawing }) {
  const mask = `url("${drawingUrl(drawing)}")`;
  return (
    <span
      className="competency-look__drawing"
      aria-hidden="true"
      style={{ maskImage: mask, WebkitMaskImage: mask }}
      data-drawing={drawing}
    />
  );
}

/** Icon and drawing on the website. Null follows the name, also when it changes later. */
export function CompetencyLookFields({
  name,
  icon,
  drawing,
  onIcon,
  onDrawing,
}: {
  name: string;
  icon: CompetencyIcon | null;
  drawing: EventDrawing | null;
  onIcon: (value: CompetencyIcon | null) => void;
  onDrawing: (value: EventDrawing | null) => void;
}) {
  const [open, setOpen] = useState<'icon' | 'drawing' | null>(null);
  const root = useRef<HTMLDivElement>(null);
  // The choices open at the end of the dialog, mostly below what it shows.
  useEffect(() => {
    if (open) root.current?.scrollIntoView?.({ block: 'start' });
  }, [open]);
  const suggested = suggestedLook(name);
  const toggle = (field: 'icon' | 'drawing') => setOpen(open === field ? null : field);
  return (
    <div className="competency-look" ref={root}>
      <div className="competency-look__fields">
        <LookField
          title="Icon"
          view={<CompetencyIconView icon={icon ?? suggested.icon} size={40} />}
          label={ICON_LABELS[icon ?? suggested.icon]}
          chosen={icon !== null}
          open={open === 'icon'}
          onToggle={() => toggle('icon')}
        />
        <LookField
          title="Drawing"
          view={<DrawingView drawing={drawing ?? suggested.drawing} />}
          label={DRAWING_LABELS[drawing ?? suggested.drawing]}
          chosen={drawing !== null}
          open={open === 'drawing'}
          onToggle={() => toggle('drawing')}
        />
      </div>
      {open === 'icon' && (
        <Choices
          field="icon"
          value={icon}
          suggested={suggested.icon}
          values={ICONS}
          labels={ICON_LABELS}
          view={(value) => <CompetencyIconView icon={value} size={32} />}
          onChange={onIcon}
        />
      )}
      {open === 'drawing' && (
        <Choices
          field="drawing"
          value={drawing}
          suggested={suggested.drawing}
          values={DRAWINGS}
          labels={DRAWING_LABELS}
          view={(value) => <DrawingView drawing={value} />}
          onChange={onDrawing}
        />
      )}
    </div>
  );
}

function LookField({
  title,
  view,
  label,
  chosen,
  open,
  onToggle,
}: {
  title: string;
  view: ReactNode;
  label: string;
  chosen: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const id = title.toLowerCase();
  return (
    <div className="competency-look__field" role="group" aria-labelledby={`competency-${id}-title`}>
      <p className="cds--label" id={`competency-${id}-title`}>
        {title}
      </p>
      <div className="competency-look__preview">{view}</div>
      <p className="competency-look__value">{label}</p>
      <p className="competency-look__source">{chosen ? 'Chosen' : 'Suggested from the name'}</p>
      <Button
        kind="tertiary"
        size="sm"
        aria-expanded={open}
        aria-label={open ? `Close ${id} selection` : `Change ${id}`}
        onClick={onToggle}
      >
        {open ? 'Close' : 'Change'}
      </Button>
    </div>
  );
}

function Choices<T extends string>({
  field,
  value,
  suggested,
  values,
  labels,
  view,
  onChange,
}: {
  field: string;
  value: T | null;
  suggested: T;
  values: readonly T[];
  labels: Record<T, string>;
  view: (value: T) => ReactNode;
  onChange: (value: T | null) => void;
}) {
  return (
    <TileGroup
      legend={`Choose the ${field}`}
      name={`competency-${field}`}
      valueSelected={value ?? SUGGESTED}
      onChange={(next) => onChange(next === SUGGESTED ? null : (next as T))}
      className={`competency-look__choices competency-look__choices--${field}`}
    >
      <RadioTile id={`competency-${field}-${SUGGESTED}`} value={SUGGESTED}>
        {view(suggested)}
        <span>Suggested: {labels[suggested]}</span>
      </RadioTile>
      {values.map((item) => (
        <RadioTile key={item} id={`competency-${field}-${item}`} value={item}>
          {view(item)}
          <span>{labels[item]}</span>
        </RadioTile>
      ))}
    </TileGroup>
  );
}
