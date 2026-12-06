import { useEffect, useState } from 'react';
import { useLatestCallback } from '../../../app/useLatestCallback';

const idleTimeoutSeconds = 45;

/** What counts as someone still using the tablet: a tap, a key, typing on the on-screen keyboard or scrolling. */
const activityEvents = ['pointerdown', 'keydown', 'input', 'scroll', 'wheel', 'touchmove'] as const;

/**
 * A shared tablet must not keep a half-entered PIN or email on screen after the person walked away. Counts down from
 * `seconds` and calls onTimeout at zero; any touch on the tablet starts over, and so does a change of `activity` (for
 * what happens elsewhere, such as a file arriving from the person's phone). Returns the seconds left.
 */
export function useIdleCountdown(onTimeout: () => void, seconds = idleTimeoutSeconds, activity?: unknown) {
  const [left, setLeft] = useState(seconds);
  const timeout = useLatestCallback(onTimeout);
  useEffect(() => {
    const resetTimer = () => setLeft(seconds);
    // Captured, so scrolling inside a list counts as well as scrolling the page.
    activityEvents.forEach((name) => window.addEventListener(name, resetTimer, true));
    const timer = window.setInterval(() => setLeft((current) => current - 1), 1000);
    return () => {
      activityEvents.forEach((name) => window.removeEventListener(name, resetTimer, true));
      window.clearInterval(timer);
    };
  }, [seconds]);
  useEffect(() => {
    setLeft(seconds);
  }, [activity, seconds]);
  useEffect(() => {
    if (left <= 0) timeout();
  }, [left, timeout]);
  return Math.max(left, 0);
}

/** Counts down once per second and calls onDone at zero (the result screen returns to the start screen). */
export function useReturnCountdown(seconds: number, onDone: () => void, paused = false) {
  const [left, setLeft] = useState(seconds);
  const done = useLatestCallback(onDone);
  useEffect(() => {
    if (paused) return undefined;
    const timer = window.setInterval(() => setLeft((current) => current - 1), 1000);
    return () => window.clearInterval(timer);
  }, [paused]);
  useEffect(() => {
    if (left <= 0) done();
  }, [left, done]);
  return Math.max(left, 0);
}
