import { useState } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { SignageWidget, SignageWorkshopWidget } from '../../api/generated/models';
import { renderRoute } from '../../test/render';
import { starterBlocks, STARTERS } from './sceneStarters';
import { mockSignage } from './testFixtures';
import { WidgetFields } from './WidgetFields';
import { sceneMachineIds, usesCameraContent } from './widgets';
import { defaultWorkshop, workshopError } from './workshop';

vi.mock('../auth/auth', () => ({
  useCurrentUser: () => ({ permissions: [], authentication: { reauthenticationRequired: [] } }),
}));

const machines = ['Bambu X1C 01', 'Bambu H2D', 'Prusa', 'Laser'].map((name, index) => ({
  id: `m${index}`,
  name,
  hasCamera: true,
}));

describe('Workshop fields', () => {
  it('adds up to three printers with the drawing that fits, and orders and removes them', async () => {
    const seen: { current: SignageWorkshopWidget } = { current: defaultWorkshop() };
    function Harness() {
      const [widget, setWidget] = useState<SignageWidget>(seen.current);
      const onChange = (next: SignageWidget) => {
        setWidget(next);
        seen.current = next as SignageWorkshopWidget;
      };
      return <WidgetFields widget={widget} assets={[]} machines={machines} onChange={onChange} />;
    }
    mockSignage(['signage.manage']);
    renderRoute(<Harness />);
    const user = userEvent.setup();
    for (const id of ['m0', 'm1', 'm2']) await user.selectOptions(screen.getByLabelText('Add printer'), id);
    expect(seen.current.machines.map(({ drawing }) => drawing)).toEqual(['x1c', 'h2d', 'printer']);
    expect(screen.queryByLabelText('Add printer')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move Bambu H2D up' }));
    await user.click(screen.getByRole('button', { name: 'Remove Prusa' }));
    expect(seen.current.machines.map(({ machineId }) => machineId)).toEqual(['m1', 'm0']);
    expect(workshopError(seen.current)).toBeNull();
  });

  it('starts as a whole 32:9 screen in the look of the makerspace', () => {
    const starter = STARTERS.find(({ id }) => id === 'workshop')!;
    const brand = { name: 'Lab', colors: { primary: '#AA0000', secondary: '#00aa00', accent: '#0000aa' } };
    const [block] = starterBlocks(starter, starter.aspectRatio!, brand);
    expect(block).toMatchObject({ x: 0, y: 0, w: 3840, h: 1080 });
    expect(block.widget).toMatchObject({ type: 'workshop', name: 'Lab', colors: { primary: '#aa0000' } });
  });

  it('mirrors the limits of the server and counts as camera content with printers', () => {
    const printer = { machineId: 'm0', drawing: 'x1c' as const };
    const widget = { ...defaultWorkshop(), machines: [printer] };
    expect(workshopError({ ...widget, machines: [printer, printer] })).toBe('Each printer can be chosen once.');
    expect(workshopError({ ...widget, name: ' ' })).not.toBeNull();
    expect(workshopError({ ...widget, darkUntil: widget.darkFrom })).not.toBeNull();
    expect(workshopError({ ...widget, colors: { ...widget.colors, accent: 'red' } })).not.toBeNull();
    expect(usesCameraContent(widget)).toBe(true);
    expect(usesCameraContent(defaultWorkshop())).toBe(false);
    expect(sceneMachineIds([{ widget }])).toEqual(['m0']);
  });
});
