import { describe, expect, it } from 'vitest';
import { ItemIcon } from '../../api/generated/models';
import { ART_GROUPS, artOf, placeArtOf } from './machineModel';

describe('The drawings of machines and places', () => {
  it('offers every icon exactly once', () => {
    expect(ART_GROUPS.flatMap(({ arts }) => arts).sort()).toEqual(Object.values(ItemIcon).sort());
  });

  it.each([
    ['3D Printing Rack', 'printer_rack'],
    ['Workbench 2', 'workbench'],
    ['PCs', 'desk_pcs'],
    ['Materialschrank', 'cupboard'],
    ['Lagerregal', 'shelf'],
    ['Bike rack', 'bicycle'],
    ['Black room', 'room'],
  ])('suggests a drawing for the place %s', (name, icon) => expect(placeArtOf(name)).toBe(icon));

  it.each([
    ['Bambu Lab H2D', 'printer_closed'],
    ['Table saw', 'saw'],
    ['Industrial thing', 'machine'],
  ])('suggests a drawing for the machine %s', (name, icon) => expect(artOf(name)).toBe(icon));
});
