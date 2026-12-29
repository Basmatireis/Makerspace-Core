import type { CompetencyIcon, EventDrawing } from '../../api/generated/models';

/** What the icons of the website stand for, in the order they are offered. */
export const ICON_LABELS: Record<CompetencyIcon, string> = {
  printer: '3D printer',
  laser: 'Laser',
  needle: 'Needle and thread',
  milling_cutter: 'Milling cutter',
  lathe: 'Lathe',
  bicycle: 'Bicycle',
  soldering_iron: 'Soldering iron',
  uv_printer: 'UV printer',
  mug: 'Printed mug',
  vinyl: 'Vinyl',
  scanner: '3D scan',
  drill: 'Drill',
};
export const ICONS = Object.keys(ICON_LABELS) as CompetencyIcon[];

/** The icons as the website draws them (public/images/icons.svg there), on a ground of 24 × 24. */
export const ICON_PATHS: Record<CompetencyIcon, string> = {
  printer: 'M4 21V3h16v18M2 21h20M9 3v5h6V3M12 8v3M8 21v-4h8v4M9.5 17v-3h5v3',
  laser: 'M7 2h10v6l-3 3h-4L7 8zM12 11v7M3 21h7M14 21h7M12 18l-4-2M12 18l4-2M12 18v3',
  needle: 'M20 2 9 15M20 2c1 1 1 2 0 3L9 15l-2 1 1-3zM18 6c5 6-3 8-7 9s-9 1-8 6',
  milling_cutter: 'M8 2h8v7H8zM10 9v8l2 4 2-4V9M10 13l4-2M10 17l4-2M2 21h6M16 21h6',
  lathe: 'M3 4h4v16H3zM7 8h6v8H7zM13 10h6v4h-6zM19 12h3M13 21l2-4 2 4z',
  bicycle:
    'M1.5 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M14.5 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M5.5 16 9 8h7l2.5 8M9 8l3.5 8 3.5-8M5.5 16h7M7.5 8h3M16 8l-.8-3h3',
  soldering_iron: 'M21 3 13 11M15 7l2 2M13 11l-6 6-2 2M14 12l-6 6M12 10l-6 6M2 22h9M4 13c-2-2 2-3 0-6M9 9c-2-2 2-3 0-6',
  uv_printer: 'M3 3h18v5H3zM7 8l-2 6M12 8v6M17 8l2 6M3 18h18v3H3z',
  mug: 'M4 7h12v14H4zM16 10h3c3 0 3 7 0 7h-3M7 4c0-1 1-1 1-2M12 4c0-1 1-1 1-2M10 11l1 2h2l-1.5 1.5.5 2.5-2-1.5-2 1.5.5-2.5L7 13h2z',
  vinyl: 'M3 4h18v5H3zM5 9v12h9l5-5V9M14 21v-5h5M9 13l3 3',
  scanner: 'M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M12 6.5l5 3v5.5l-5 3-5-3V9.5zM12 12v6M7 9.5l5 2.5 5-2.5',
  drill: 'M3 5h12v7H3zM15 7h4v3h-4zM19 8.5h4M6 12l-1 9h6l-1-9M10 14h2',
};

interface Look {
  icon: CompetencyIcon;
  drawing: EventDrawing;
}
// The website picks by the same rules while nothing is chosen (AREAS in its src/lib/site.ts). Keep both alike.
const BY_NAME: [RegExp, CompetencyIcon, EventDrawing][] = [
  [/3d-?(druck|print)/, 'printer', 'filament_printer'],
  [/laser/, 'laser', 'laser_cutter'],
  [/stick|embroider/, 'needle', 'embroidery_machine'],
  [/fraes|cnc|(^|-)mill(ing)?(-|$)/, 'milling_cutter', 'cnc_mill'],
  [/^drehen|drehbank|drehmaschine|^turning|(^|-)lathe/, 'lathe', 'lathe'],
  [/fahrrad|rad-|(^|-)bikes?(-|$)|bicycle/, 'bicycle', 'bicycle_stand'],
  [/loet|elektronik|solder|electronic/, 'soldering_iron', 'electronics_bench'],
  [/uv/, 'uv_printer', 'uv_printer'],
  [/sublimation/, 'mug', 'sublimation_printer'],
  [/siebdruck|screen-?print/, 'mug', 'screen_printing_press'],
  [/folie|vinyl|plott/, 'vinyl', 'vinyl_cutter'],
  [/scan/, 'scanner', 'object_scanner'],
  [/bohr|werkzeug|holz|drill|(^|-)(hand-?|power-?)?tools?(-|$)|wood/, 'drill', 'drill_press'],
];

/** The icon and drawing the website shows for a competency with this name while nothing is chosen. */
export function suggestedLook(name: string): Look {
  const letters: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
  const slug = name
    .toLowerCase()
    .replace(/[äöüß]/g, (letter) => letters[letter]!)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const [, icon, drawing] = BY_NAME.find(([pattern]) => pattern.test(slug)) ?? [null, 'drill', 'electronics_bench'];
  return { icon: icon as CompetencyIcon, drawing: drawing as EventDrawing };
}
