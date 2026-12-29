import type { CompetencyIcon } from '../../api/generated/models';
import { ICON_PATHS } from './competencyLook';

/** An icon of the website, which are its own and not Carbon's. Decorative: say it in text. */
export function CompetencyIconView({ icon, size }: { icon: CompetencyIcon; size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
      data-icon={icon}
    >
      <path d={ICON_PATHS[icon]} />
    </svg>
  );
}
