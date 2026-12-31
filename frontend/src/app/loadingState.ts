import { useEffect, useState, useSyncExternalStore } from 'react';

/** Pages that load quickly never show a loading state. */
const SHOW_AFTER_MS = 200;
const SLOW_AFTER_MS = 8000;
/** The code of a page and its data load one after the other; a gap this short still counts as the same wait. */
const SAME_WAIT_MS = 200;

// All loading states on the screen form one wait, however many there are.
let count = 0;
let startedAt = 0;
let endedAt = -Infinity;
const listeners = new Set<() => void>();

const now = () => performance.now();

function begin() {
  if (count === 0 && now() - endedAt > SAME_WAIT_MS) startedAt = now();
  count += 1;
  listeners.forEach((listener) => listener());
  return () => {
    count -= 1;
    if (count === 0) endedAt = now();
    listeners.forEach((listener) => listener());
  };
}

/** Grey shapes are on the screen already, so the next ones replace them at once instead of leaving a gap. */
const alreadyShown = () => (count > 0 || now() - endedAt <= SAME_WAIT_MS) && now() - startedAt >= SHOW_AFTER_MS;

/** Counts the component as loading while it is mounted. Returns whether to show it without the initial delay. */
export function useLoadingState(): boolean {
  const [immediate] = useState(alreadyShown);
  useEffect(begin, []);
  return immediate;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const subscribeOnline = (listener: () => void) => {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
};

/** Why the current wait takes long, or null while there is nothing to say. */
export function useSlowLoading(): 'slow' | 'offline' | null {
  const loading = useSyncExternalStore(subscribe, () => count > 0);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const timer = window.setTimeout(() => setSlow(true), Math.max(0, SLOW_AFTER_MS - (now() - startedAt)));
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [loading]);
  if (!loading) return null;
  if (!online) return 'offline';
  return slow ? 'slow' : null;
}
