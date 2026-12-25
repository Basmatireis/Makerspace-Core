import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';

const stop = (event: SyntheticEvent) => event.stopPropagation();

/**
 * Puts a dialog at the end of the page and gives the focus back to the control that opened it. React passes its events
 * on to the component that opened it, and a dialog around that component would take a click in here for a click outside
 * of itself, so they end here.
 */
export function Overlay({ children }: { children: ReactNode }) {
  const [opener] = useState(() => document.activeElement);
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      window.setTimeout(() => {
        if (!open.current && opener instanceof HTMLElement && opener.isConnected) opener.focus();
      }, 0);
    };
  }, [opener]);
  return createPortal(
    <div role="presentation" onMouseDown={stop} onClick={stop} onKeyDown={stop} onFocus={stop} onBlur={stop}>
      {children}
    </div>,
    document.body,
  );
}
