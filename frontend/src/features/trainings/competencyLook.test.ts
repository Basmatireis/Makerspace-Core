import { describe, expect, it } from 'vitest';
import { suggestedLook } from './competencyLook';

describe('suggestedLook', () => {
  it.each([
    ['3D-Druck', '3D printing', 'printer', 'filament_printer'],
    ['Lasern', 'Laser cutting', 'laser', 'laser_cutter'],
    ['Fräsen', 'Milling', 'milling_cutter', 'cnc_mill'],
    ['Löten', 'Soldering', 'soldering_iron', 'electronics_bench'],
    ['Siebdruck', 'Screen printing', 'mug', 'screen_printing_press'],
  ])('suggests the same for %s and %s', (german, english, icon, drawing) => {
    expect(suggestedLook(german)).toEqual({ icon, drawing });
    expect(suggestedLook(english)).toEqual({ icon, drawing });
  });
  it('has a general one for anything else', () => {
    expect(suggestedLook('Erste Hilfe')).toEqual({ icon: 'drill', drawing: 'electronics_bench' });
  });
});
