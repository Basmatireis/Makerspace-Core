import type { EventDrawing } from '../../api/generated/models';

/** What the drawings of the website show, in the order they are offered. */
export const DRAWING_LABELS: Record<EventDrawing, string> = {
  filament_printer: '3D printer',
  filament_printer_large: '3D printer, large',
  filament_printer_single: '3D printer, one spool',
  filament_printer_open: '3D printer, open frame',
  laser_cutter: 'Laser cutter',
  laser_cutter_open: 'Laser cutter, open lid',
  embroidery_machine: 'Embroidery machine',
  embroidery_machine_small: 'Embroidery machine, small',
  vinyl_cutter: 'Vinyl cutter',
  screen_printing_press: 'Screen printing press',
  uv_printer: 'UV printer',
  sublimation_printer: 'Sublimation printer',
  cnc_mill: 'CNC mill',
  cnc_mill_open: 'CNC mill, open frame',
  lathe: 'Lathe',
  drill_press: 'Drill press',
  cordless_drill: 'Cordless drill',
  electronics_bench: 'Electronics bench',
  multimeter: 'Multimeter',
  bicycle: 'Bicycle',
  bicycle_stand: 'Bicycle on a repair stand',
  object_scanner: '3D scanner',
  object_scanner_panel: '3D scanner with panel',
};
export const DRAWINGS = Object.keys(DRAWING_LABELS) as EventDrawing[];

const images = import.meta.glob<string>('./drawings/*.webp', { eager: true, query: '?url', import: 'default' });
/** Line drawing on a transparent ground, taken from the website and used as a mask so it takes the text colour. */
export const drawingUrl = (drawing: EventDrawing) => images[`./drawings/${drawing}.webp`];
