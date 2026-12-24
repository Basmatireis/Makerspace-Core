import type { Pen, Solid } from './pen';

/** Seconds a machine works in its animation, and how long it shows the finished piece. */
export const JOB_SECONDS = 13;
export const HOLD_SECONDS = 3;

/** One moment of a machine: its parts and, in the filled style, effects drawn on top of everything (beam, chips). */
export type Model = { solids: Solid[]; effects?: () => void };

/** Builds a machine at `progress` (0 to 1) of its job, `time` seconds after the start. */
export type ModelBuilder = (pen: Pen, progress: number, time: number) => Model;
