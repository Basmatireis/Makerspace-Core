import { useEffect, useState } from 'react';

/** Gives the focus back to what opened a dialog that is unmounted to close it, which Carbon's Modal does not do. */
export function useReturnFocus() {
  const [launcher] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (launcher instanceof HTMLElement && launcher.isConnected) launcher.focus();
    },
    [launcher],
  );
}
