import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignageWorkshopWidget } from '../../../../api/generated/models';
import { defaultWorkshop } from '../../workshop';
import type { RenderAnnouncement, RenderData, RenderMachine, RenderTodo } from '../types';
import { dueOf, machineFigures, noticeOf, todoRows } from './workshopModel';
import { WorkshopWidget } from './WorkshopWidget';

const NOW = Date.parse('2027-01-04T23:30:00Z'); // already 5 January in Vienna
const ZONE = 'Europe/Vienna';
const machine = (machineId: string, patch: Partial<RenderMachine> = {}): RenderMachine => ({
  machineId,
  name: machineId,
  state: 'idle',
  progressPercent: null,
  remainingMinutes: null,
  stale: false,
  ...patch,
});
const printing = { state: 'printing', progressPercent: 62, remainingMinutes: 72 } as const;
const todo = (id: string, patch: Partial<RenderTodo> = {}): RenderTodo => ({ id, title: id, taken: false, ...patch });
const notice = (id: string, patch: Partial<RenderAnnouncement> = {}): RenderAnnouncement => ({
  id,
  templateId: null,
  showAs: 'banner',
  tone: 'info',
  title: id,
  body: '',
  startsAt: 0,
  ...patch,
});
const data = (patch: Partial<RenderData> = {}): RenderData => ({
  now: NOW,
  liveAvailable: true,
  machines: [],
  announcements: [],
  openDays: [{ startsAt: '2027-01-07T15:00:00Z', endsAt: '2027-01-07T18:00:00Z', status: 'scheduled' }],
  events: [],
  todos: [],
  timeZone: ZONE,
  assetUrl: () => null,
  ...patch,
});
const widget: SignageWorkshopWidget = {
  ...defaultWorkshop(),
  machines: [
    { machineId: 'X1C 01', drawing: 'x1c' },
    { machineId: 'H2D', drawing: 'h2d' },
  ],
};
const element = (live: RenderData) => <WorkshopWidget widget={widget} data={live} width={3840} height={1080} />;

// jsdom has no AnimationEvent, so React listens for the prefixed name.
const endAnimation = (target: Element) => fireEvent(target, new Event('webkitAnimationEnd', { bubbles: true }));

beforeEach(() => {
  // jsdom has no canvas; the drawings stay empty.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

describe('workshop screen', () => {
  it('shows the camera only while a printer prints and has one, otherwise its drawing', () => {
    const cameraView = ({ name }: RenderMachine) => <video muted aria-label={`camera of ${name}`} />;
    const machines = [machine('X1C 01', printing), machine('H2D', printing)];
    const live = data({ machines, cameraView, unavailableCameras: new Set(['H2D']) });
    const { rerender } = render(element(live));
    expect(screen.getByLabelText('camera of X1C 01')).toBeInTheDocument();
    expect(screen.queryByLabelText('camera of H2D')).not.toBeInTheDocument();
    expect(screen.getByText('Live')).not.toBeVisible();
    fireEvent.playing(screen.getByLabelText('camera of X1C 01'));
    expect(screen.getByText('Live')).toBeVisible();
    expect(screen.getAllByText('1 h 12 min left')).toHaveLength(2);
    rerender(element(data({ machines: [machine('X1C 01'), machine('H2D')], cameraView })));
    expect(screen.queryByText('Live')).not.toBeInTheDocument();
    expect(screen.getAllByText('Ready to print.')).toHaveLength(2);
  });

  it('leaves out a printer that is hidden from signage', () => {
    render(element(data({ machines: [machine('H2D')] })));
    expect(screen.getByText('H2D')).toBeInTheDocument();
    expect(screen.queryByText('X1C 01')).not.toBeInTheDocument();
  });

  it('lists the to-dos, strikes a finished one and then lets it go', () => {
    const open = [todo('Vacuum', { dueOn: '2027-01-04' }), todo('Bin', { taken: true })];
    const { rerender } = render(element(data({ todos: open })));
    expect(screen.getByText('1 day late')).toBeInTheDocument();
    expect(screen.getByText('taken')).toBeInTheDocument();
    const done = data({ todos: [{ ...open[0], doneAt: '2027-01-04T23:30:00Z' }, open[1]] });
    rerender(element(done));
    const row = screen.getByText('Vacuum').closest('li')!;
    expect(row).toHaveClass('ws-todo--done');
    endAnimation(within(row).getByText('Vacuum'));
    expect(row).toBeInTheDocument();
    endAnimation(row);
    expect(screen.queryByText('Vacuum')).not.toBeInTheDocument();
    rerender(element(data({ todos: [] })));
    expect(screen.getByText(/done\./)).toBeInTheDocument();
  });

  it('is in English, also the notices', () => {
    const item = notice('a', { title: 'Laser kaputt', titleEn: 'Laser broken', body: 'Nicht einschalten' });
    render(element(data({ announcements: [item] })));
    expect(screen.getByText('Laser broken')).toBeInTheDocument();
    expect(screen.getByText('Nicht einschalten')).toBeInTheDocument();
    expect(screen.getByText('Thu 7 Jan 16:00–19:00')).toBeInTheDocument();
  });
});

describe('workshop model', () => {
  it('says what a machine does', () => {
    const line = (patch: Partial<RenderMachine>, live = true) => machineFigures(machine('m', patch), live).line;
    expect(line({})).toBe('Ready to print.');
    expect(line({ state: 'failed' })).toBe('The last print failed.');
    expect(line({ outOfService: true })).toBe('Out of service.');
    expect(line({ state: 'unknown' })).toBe('Status unknown.');
    expect(line({ ...printing, stale: true })).toBe('Status unknown.');
    expect(line(printing, false)).toBe('Status unknown.');
    expect(line({ ...printing, state: 'paused' })).toBe('Paused.');
  });

  it('counts days in the time zone of the makerspace', () => {
    expect(dueOf('2027-01-05', NOW, ZONE)).toEqual({ text: 'today', tone: 'today' });
    expect(dueOf('2027-01-06', NOW, ZONE)?.text).toBe('by tomorrow');
    expect(dueOf('2027-01-12', NOW, ZONE)?.text).toBe('by Tue 12 Jan');
    expect(dueOf('2027-01-02', NOW, ZONE)).toEqual({ text: '3 days late', tone: 'late' });
    expect(dueOf(undefined, NOW, ZONE)).toBeNull();
  });

  it('keeps the last row for what does not fit', () => {
    const todos = Array.from({ length: 9 }, (_unused, index) => todo(`${index}`));
    expect(todoRows(todos.slice(0, 7))).toMatchObject({ open: 7, more: 0 });
    expect(todoRows(todos)).toMatchObject({ open: 9, more: 3 });
    expect(todoRows(todos).rows).toHaveLength(6);
  });

  it('takes turns between notices and leaves out one over the full screen', () => {
    const items = [notice('full', { showAs: 'full' }), notice('a'), notice('b')];
    expect(noticeOf(items, 0)?.id).toBe('a');
    expect(noticeOf(items, 12_000)?.id).toBe('b');
    expect(noticeOf(items.slice(0, 1), 0)).toBeNull();
  });
});
