import type { KeyboardEvent } from 'react';

/** Enter in a field applies, Escape cancels. */
export const editKeys = (apply: () => void, cancel: () => void) => (event: KeyboardEvent<HTMLElement>) => {
  if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
    event.preventDefault();
    apply();
  }
  if (event.key === 'Escape') cancel();
};
