import { describe, expect, it } from 'vitest';
import { JOB_SECONDS, REST_SECONDS } from './machines/machine';
import { Rota } from './rota';

const cycle = JOB_SECONDS + REST_SECONDS;

describe('Rota', () => {
  it('keeps two machines working and hands over to the one that has waited longest', () => {
    const [a, b, c, d] = [cycle / 2, 0, 5, 0].map((seconds) => ({ seconds }));
    const rota = new Rota([a, b, c, d]);

    expect(rota.advance(1)).toEqual([a, b]);
    expect(c.seconds).toBe(5);

    // The first machine finishes its job and rests at the end of it.
    rota.advance(cycle / 2);
    expect(a.seconds).toBe(cycle);
    expect(rota.advance(1)).toEqual([b, c]);

    rota.advance(cycle);
    expect(rota.advance(1)).toEqual([d, a]);
    expect(a.seconds).toBe(1);
  });
});
