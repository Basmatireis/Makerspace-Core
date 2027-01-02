import type { ReactNode } from 'react';
import { WarningAltFilled } from '@carbon/icons-react';
import './warningNote.scss';

/** Something that waits for somebody, as a short text with Carbon's warning icon. */
export function WarningNote({ children }: { children: ReactNode }) {
  return (
    <span className="warning-note">
      <WarningAltFilled aria-hidden="true" />
      {children}
    </span>
  );
}
