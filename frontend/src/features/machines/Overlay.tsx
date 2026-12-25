import type { ReactNode, SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';

const stop = (event: SyntheticEvent) => event.stopPropagation();

/**
 * Puts a dialog at the end of the page. React passes its events on to the component that opened it, and a dialog
 * around that component would take a click in here for a click outside of itself, so they end here.
 */
export const Overlay = ({ children }: { children: ReactNode }) =>
  createPortal(
    <div role="presentation" onMouseDown={stop} onClick={stop} onKeyDown={stop} onFocus={stop} onBlur={stop}>
      {children}
    </div>,
    document.body,
  );
