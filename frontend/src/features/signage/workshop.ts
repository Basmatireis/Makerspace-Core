import type { SignageWorkshopMachine, SignageWorkshopWidget } from '../../api/generated/models';
import { appearanceError, brandOf, NEUTRAL_BRAND, POSTER_LIMITS, posterColorsError, type PosterBrand } from './poster';

// Defaults, labels and validation of the workshop widget; the validation mirrors backend/internal/signage/workshop.go.

export const WORKSHOP_MACHINES = 3;

export const WORKSHOP_DRAWING_LABELS: Record<SignageWorkshopMachine['drawing'], string> = {
  x1c: 'Bambu Lab X1 Carbon',
  h2d: 'Bambu Lab H2D',
  printer: 'Another 3D printer',
};

/** The drawing that fits a machine's name. */
export const drawingFor = (name: string): SignageWorkshopMachine['drawing'] =>
  /\bx1/i.test(name) ? 'x1c' : /\bh2/i.test(name) ? 'h2d' : 'printer';

export const defaultWorkshop = (brand: PosterBrand = NEUTRAL_BRAND): SignageWorkshopWidget => ({
  type: 'workshop',
  ...brandOf(brand),
  logoMediaId: null,
  appearance: 'schedule',
  darkFrom: '17:00',
  darkUntil: '08:00',
  machines: [],
});

export function workshopError(widget: SignageWorkshopWidget): string | null {
  if (widget.name.trim() === '' || [...widget.name].length > POSTER_LIMITS.name)
    return `The name in the column has 1 to ${POSTER_LIMITS.name} characters.`;
  const ids = widget.machines.map(({ machineId }) => machineId);
  if (ids.length > WORKSHOP_MACHINES) return `The screen shows at most ${WORKSHOP_MACHINES} printers.`;
  if (new Set(ids).size !== ids.length) return 'Each printer can be chosen once.';
  return posterColorsError(widget.colors) ?? appearanceError(widget);
}
