import { JOB_SECONDS, REST_SECONDS } from './machines/machine';

const CYCLE_SECONDS = JOB_SECONDS + REST_SECONDS;
const WORKING_AT_ONCE = 2;

/** Lets two machines work at a time. Each finishes its job, then the one that has waited longest takes over. */
export class Rota<Worker extends { seconds: number }> {
  private readonly waiting: Worker[];
  private working: Worker[] = [];

  constructor(workers: readonly Worker[]) {
    this.waiting = [...workers];
  }

  /** Moves the working machines on and returns them. */
  advance(seconds: number): readonly Worker[] {
    while (this.working.length < WORKING_AT_ONCE) {
      const next = this.waiting.shift();
      if (!next) break;
      if (next.seconds >= CYCLE_SECONDS) next.seconds = 0;
      this.working.push(next);
    }
    const moved = this.working;
    for (const worker of moved) worker.seconds = Math.min(CYCLE_SECONDS, worker.seconds + seconds);
    this.working = moved.filter((worker) => worker.seconds < CYCLE_SECONDS);
    this.waiting.push(...moved.filter((worker) => worker.seconds >= CYCLE_SECONDS));
    return moved;
  }
}
