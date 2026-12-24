import { describe, expect, it } from 'vitest';
import { JOB_SECONDS, REST_SECONDS } from './machines/machine';
import type { Mesh } from './mesh';
import { machineMesh, plinths, stillLife } from './plinths';

const colors = { primary: '#57569f', secondary: '#ffbf3d', accent: '#e76f12' };
const numbers = (mesh: Mesh) => Object.values(mesh).flat();

describe('the machines of the sign-in scene', () => {
  it.each(plinths('dark', colors).map((plinth) => [plinth.machine.name, plinth] as const))(
    '%s draws only valid shapes and moves during its job',
    (_name, plinth) => {
      const at = machineMesh(plinth);
      for (const seconds of [0, 0.3, 5, JOB_SECONDS * 0.95, JOB_SECONDS, JOB_SECONDS + REST_SECONDS]) {
        const mesh = at(seconds);
        expect(mesh.triangles.length).toBeGreaterThan(0);
        expect(numbers(mesh).every(Number.isFinite)).toBe(true);
      }
      expect(numbers(at(5))).not.toEqual(numbers(at(6)));
    },
  );

  it.each(['light', 'dark'] as const)('puts them on plinths in the %s theme', (scheme) => {
    const still = stillLife(scheme, colors, plinths(scheme, colors));
    expect(numbers(still.mesh).every(Number.isFinite)).toBe(true);
    expect(numbers(still.shadows).every(Number.isFinite)).toBe(true);
  });
});
