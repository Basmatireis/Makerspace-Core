import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignagePosterWidget } from '../../../../api/generated/models';
import { defaultPoster } from '../../poster';
import type { RenderData } from '../types';
import { PosterWidget } from './PosterWidget';

const NOW = Date.parse('2027-01-07T14:59:50Z');
const openDays = [
  { startsAt: '2027-01-07T15:00:00Z', endsAt: '2027-01-07T18:00:00Z', status: 'scheduled' },
  { startsAt: '2027-01-12T15:00:00Z', endsAt: '2027-01-12T18:00:00Z', status: 'scheduled' },
];
const data = (patch: Partial<RenderData> = {}): RenderData => ({
  now: NOW,
  liveAvailable: true,
  machines: [],
  announcements: [],
  openDays,
  events: [],
  timeZone: 'Europe/Vienna',
  assetUrl: (id) => `/media/${id}`,
  ...patch,
});
const poster = (patch: Partial<SignagePosterWidget> = {}): SignagePosterWidget => ({
  ...defaultPoster({ name: 'Open Workshop', colors: { primary: '#112233', secondary: '#445566', accent: '#ffcc00' } }),
  drawings: [],
  ...patch,
});
const element = (widget: SignagePosterWidget, live: RenderData = data()) => (
  <PosterWidget widget={widget} data={live} width={1080} height={1920} />
);
const pass = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Poster', () => {
  it('plays the scenes with content by turns and changes the language once its time is over', () => {
    const widget = poster({
      languageSeconds: 15,
      scenes: [
        { kind: 'machines', seconds: 10 },
        { kind: 'live', seconds: 10 },
        { kind: 'photos', seconds: 5 },
      ],
      photos: [{ mediaId: 'stitch', caption: { de: 'Sticken.', en: 'Stitch.' } }],
    });
    render(element(widget));
    expect(screen.getByText('machen.')).toBeInTheDocument();
    // Nothing prints, so the livestream is skipped. The scene changes while the stripes cover the stage.
    pass(10_000);
    expect(screen.queryByText('Sticken.')).not.toBeInTheDocument();
    pass(900);
    expect(screen.getByText('Sticken.')).toBeInTheDocument();
    pass(5_000);
    pass(900);
    expect(screen.getByText('making.')).toBeInTheDocument();
    expect(screen.getByText('Next open day')).toBeInTheDocument();
  });

  it('turns to "open now" when the open day begins and back when it ends, without new data', () => {
    const widget = poster({ languages: 'de', scenes: [{ kind: 'machines', seconds: 300 }] });
    const { rerender } = render(element(widget));
    expect(screen.getByText('Nächster Open Day')).toBeInTheDocument();
    rerender(element(widget, data({ now: Date.parse('2027-01-07T15:00:00Z') })));
    pass(1_500);
    expect(screen.getByText('Jetzt offen')).toBeInTheDocument();
    expect(screen.getByText('einfach')).toBeInTheDocument();
    expect(screen.queryByText('Nächster Open Day')).not.toBeInTheDocument();
    rerender(element(widget, data({ now: Date.parse('2027-01-07T18:00:00Z') })));
    pass(1_500);
    expect(screen.queryByText('Jetzt offen')).not.toBeInTheDocument();
    expect(screen.getByText('Di 12. Jän')).toBeInTheDocument();
  });

  it('leaves the livestream as soon as nothing prints any more', () => {
    const widget = poster({
      languages: 'de',
      scenes: [
        { kind: 'live', seconds: 60 },
        { kind: 'machines', seconds: 60 },
      ],
    });
    const printer = { machineId: 'a', name: 'X1C 01', state: 'printing' as const, stale: false };
    const machines = [{ ...printer, progressPercent: 62, remainingMinutes: 72 }];
    const { rerender } = render(element(widget, data({ machines })));
    expect(screen.getByText('X1C 01')).toBeInTheDocument();
    expect(screen.getByText('62%')).toBeInTheDocument();
    expect(screen.getByText('noch 1 h 12 min')).toBeInTheDocument();
    rerender(element(widget));
    pass(0);
    pass(900);
    expect(screen.getByText('machen.')).toBeInTheDocument();
  });

  it('plays the stripes once per change, also while the scene below them changes', () => {
    const consoleError = vi.spyOn(console, 'error');
    const scenes = [
      { kind: 'machines' as const, seconds: 10 },
      { kind: 'photos' as const, seconds: 10 },
    ];
    const photos = [{ mediaId: 'stitch', caption: { de: 'Sticken.', en: 'Stitch.' } }];
    const { container } = render(element(poster({ languages: 'de', scenes, photos })));
    const stripes = () => container.querySelector('.po-wipe');
    pass(10_000);
    const wipe = stripes();
    expect(wipe).not.toBeNull();
    pass(900);
    expect(screen.getByText('Sticken.')).toBeInTheDocument();
    // The same element: a new one would start its animation again.
    expect(stripes()).toBe(wipe);
    pass(1_200);
    expect(stripes()).toBeNull();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('lets the stripes finish before it leaves a timelapse that cannot play', () => {
    const timelapse = { runId: 'r', machineId: 'a', machineName: 'X1C 01', endedAt: '2027-01-06T17:00:00Z' };
    const timelapses = [{ ...timelapse, printSeconds: 60, sha256: 'x', url: '/clip.mp4' }];
    const widget = poster({
      languages: 'de',
      timelapseMaxAgeDays: 0,
      scenes: [
        { kind: 'machines', seconds: 10 },
        { kind: 'timelapse', seconds: 10 },
      ],
    });
    const { container } = render(
      element(widget, data({ timelapses, timelapseUrl: (clip) => clip.url } as Partial<RenderData>)),
    );
    pass(10_000);
    pass(900);
    const wipe = container.querySelector('.po-wipe');
    fireEvent.error(container.querySelector('video')!);
    pass(100);
    expect(container.querySelector('.po-wipe')).toBe(wipe);
    // Then new stripes bring the next scene.
    pass(1_100);
    pass(0);
    expect(container.querySelector('.po-wipe')).not.toBe(wipe);
    pass(900);
    expect(screen.getByText('machen.')).toBeInTheDocument();
  });

  it('shows the headline while no configured scene has content', () => {
    render(element(poster({ languages: 'de', scenes: [{ kind: 'live', seconds: 10 }] })));
    expect(screen.getByText('machen.')).toBeInTheDocument();
  });

  it('stays still in thumbnails', () => {
    const widget = poster({
      languages: 'de',
      scenes: [
        { kind: 'machines', seconds: 5 },
        { kind: 'calendar', seconds: 5 },
      ],
    });
    const calendar = { from: '', to: '', holidays: [], breaks: [], openDays: [], events: [] };
    render(element(widget, data({ still: true, calendar })));
    pass(60_000);
    expect(screen.getByText('machen.')).toBeInTheDocument();
  });

  it('names today in the calendar', () => {
    const calendar = { from: '', to: '', holidays: [], breaks: [], openDays: [], events: [] };
    const widget = poster({ languages: 'de', scenes: [{ kind: 'calendar', seconds: 10 }] });
    render(element(widget, data({ calendar })));
    expect(screen.getByText('Heute').parentElement).toHaveTextContent('7');
  });

  it('shows a QR code only for an address', () => {
    const { rerender } = render(element(poster()));
    expect(screen.queryByRole('img', { name: /QR code/ })).not.toBeInTheDocument();
    rerender(element(poster({ qrUrl: 'https://makerspace.example' })));
    expect(screen.getByRole('img', { name: 'QR code for https://makerspace.example' })).toBeInTheDocument();
  });
});
