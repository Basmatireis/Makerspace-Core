import type { ReactNode } from 'react';
import './blocks.scss';

/** The compact lines of a card or detail panel: what it is, how it stands, and at most one action at the end. */
export function ActionRows({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul className="action-rows" aria-label={label}>
      {children}
    </ul>
  );
}

export function ActionRow({
  title,
  text,
  icon,
  children,
}: {
  title: ReactNode;
  text?: ReactNode;
  icon?: ReactNode;
  /** The state or the action at the end of the line. */
  children?: ReactNode;
}) {
  return (
    <li className="action-rows__row">
      {icon}
      <span className="action-rows__main">
        <span>{title}</span>
        {text && <small>{text}</small>}
      </span>
      {children && <span className="action-rows__end">{children}</span>}
    </li>
  );
}
