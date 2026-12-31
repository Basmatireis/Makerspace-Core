import type { CSSProperties, ReactNode } from 'react';
import { Button, OverflowMenu } from '@carbon/react';
import { Close } from '@carbon/icons-react';
import { inkOn } from './colour';

/** The top of a detail panel, in the colour of the thing itself if it has exactly one. */
export function PanelHero({
  color,
  art,
  title,
  subtitle,
  menu,
  menuLabel = 'More actions',
  onClose,
}: {
  color?: string | null;
  art?: ReactNode;
  title: string;
  subtitle: ReactNode;
  /** `OverflowMenuItem` elements; without any there is no menu. */
  menu?: ReactNode[];
  menuLabel?: string;
  onClose?: () => void;
}) {
  const items = (menu ?? []).filter(Boolean);
  return (
    <header
      className={['inv-hero', color && 'inv-hero--colour', art && 'inv-hero--art'].filter(Boolean).join(' ')}
      style={color ? ({ '--inv-c': color, '--inv-ink': inkOn(color) } as CSSProperties) : undefined}
    >
      {art}
      <div>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
      <span className="inv-hero__tools">
        {items.length > 0 && (
          <OverflowMenu size="md" aria-label={menuLabel} iconDescription={menuLabel} flipped>
            {items}
          </OverflowMenu>
        )}
        {onClose && (
          <Button
            hasIconOnly
            kind="ghost"
            size="md"
            renderIcon={Close}
            iconDescription="Close panel"
            tooltipPosition="left"
            onClick={onClose}
          />
        )}
      </span>
    </header>
  );
}
