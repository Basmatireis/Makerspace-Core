import { describe, expect, it } from 'vitest';
import type { SignagePosterWidget } from '../../../../api/generated/models';
import { defaultPoster } from '../../poster';
import type { RenderData, RenderMachine } from '../types';
import {
  availableKinds,
  firstPosition,
  isDark,
  languageOf,
  nextPosition,
  openDaysAt,
  posterCalendar,
  posterClips,
  posterPhotos,
  printersOnTurn,
} from './posterModel';

const NOW = Date.parse('2026-12-23T16:55:00+01:00');
const openDay = (startsAt: string, endsAt: string, status = 'scheduled') => ({ startsAt, endsAt, status });
const machine = (machineId: string, patch: Partial<RenderMachine> = {}): RenderMachine => ({
  machineId,
  name: machineId,
  state: 'printing',
  progressPercent: 50,
  remainingMinutes: 30,
  stale: false,
  ...patch,
});
const data = (patch: Partial<RenderData> = {}): RenderData => ({
  now: NOW,
  liveAvailable: true,
  machines: [],
  announcements: [],
  openDays: [],
  events: [],
  timeZone: 'Europe/Vienna',
  assetUrl: () => null,
  ...patch,
});
const poster = (patch: Partial<SignagePosterWidget> = {}) => ({ ...defaultPoster(), ...patch });
const ALL = { machines: true, live: true, photos: true, calendar: true, timelapse: true };

describe('dark hours', () => {
  const at = (hour: number, minute = 0) => ({ hour, minute });
  it('may span midnight', () => {
    const widget = poster({ appearance: 'schedule', darkFrom: '17:00', darkUntil: '08:00' });
    expect([at(16, 59), at(17), at(23), at(0), at(7, 59), at(8)].map((time) => isDark(widget, time))).toEqual([
      false,
      true,
      true,
      true,
      true,
      false,
    ]);
  });

  it('may lie within a day, and only count when scheduled', () => {
    const hours = { darkFrom: '10:00', darkUntil: '12:00' };
    expect(isDark(poster({ appearance: 'schedule', ...hours }), at(11))).toBe(true);
    expect(isDark(poster({ appearance: 'schedule', ...hours }), at(12))).toBe(false);
    expect(isDark(poster({ appearance: 'light', ...hours }), at(11))).toBe(false);
    expect(isDark(poster({ appearance: 'dark', ...hours }), at(3))).toBe(true);
  });
});

describe('open days', () => {
  const days = [
    openDay('2027-01-07T15:00:00Z', '2027-01-07T18:00:00Z'),
    openDay('2026-12-23T15:00:00Z', '2026-12-23T18:00:00Z'),
    openDay('2026-12-30T15:00:00Z', '2026-12-30T18:00:00Z', 'cancelled'),
  ];
  it('knows the running one from its first to its last minute', () => {
    expect(openDaysAt(days, Date.parse('2026-12-23T15:00:00Z')).current).toBe(days[1]);
    expect(openDaysAt(days, Date.parse('2026-12-23T18:00:00Z')).current).toBeNull();
  });

  it('leaves out cancelled ones', () => {
    expect(openDaysAt(days, NOW).upcoming).toEqual([days[0]]);
  });
});

describe('scenes with content', () => {
  it('needs a printing machine with a reachable camera for the livestream', () => {
    const live = (patch: Partial<RenderData>, widget = poster()) => availableKinds(widget, data(patch)).live;
    expect(live({ machines: [machine('a')] })).toBe(true);
    expect(live({ machines: [machine('a', { state: 'idle' })] })).toBe(false);
    expect(live({ machines: [machine('a')], unavailableCameras: new Set(['a']) })).toBe(false);
    expect(live({ machines: [machine('a')], liveAvailable: false })).toBe(false);
    expect(live({ machines: [machine('a')] }, poster({ machineIds: ['b'] }))).toBe(false);
  });

  it('leaves out photos and clips that cannot be loaded', () => {
    const photos = [{ mediaId: 'p', caption: { de: '', en: '' } }];
    expect(availableKinds(poster({ photos }), data()).photos).toBe(false);
    expect(availableKinds(poster({ photos }), data({ assetUrl: (id) => id })).photos).toBe(true);
    expect(availableKinds(poster(), data())).toEqual({
      ...ALL,
      live: false,
      photos: false,
      calendar: false,
      timelapse: false,
    });
  });

  it('shows the folder in a draft and the listed photos in a publication', () => {
    const photo = (mediaId: string) => ({ mediaId, caption: { de: '', en: '' } });
    const widget = poster({ photoFolderId: 'folder', photos: [photo('published')] });
    const sources = (patch: Partial<RenderData>) =>
      posterPhotos(widget, data({ assetUrl: (id) => id, ...patch })).map(({ src }) => src);
    expect(sources({ folderImages: (id) => [`${id}-1`, `${id}-2`] })).toEqual(['folder-1', 'folder-2']);
    expect(sources({})).toEqual(['published']);
    const caption = { de: 'Sticken.', en: '' };
    const draft = data({ assetUrl: (id) => id, folderImages: () => ['a'], imageCaption: () => caption });
    expect(posterPhotos(widget, draft)).toEqual([{ src: 'a', caption }]);
  });

  it('alternates the newest clips within the age limit', () => {
    const clip = (runId: string, endedAt: string) => ({
      runId,
      machineId: 'a',
      machineName: 'A',
      endedAt,
      sha256: '',
      url: runId,
    });
    const timelapses = [
      clip('old', '2026-10-01T00:00:00Z'),
      clip('second', '2026-12-20T00:00:00Z'),
      clip('first', '2026-12-22T00:00:00Z'),
    ];
    const runs = (patch: Partial<SignagePosterWidget>) =>
      posterClips(poster(patch), data({ timelapses, timelapseUrl: ({ url }) => url })).map(({ runId }) => runId);
    expect(runs({})).toEqual(['first', 'second']);
    expect(runs({ timelapseMaxAgeDays: 0 })).toEqual(['first', 'second', 'old']);
    expect(runs({ timelapseCount: 1 })).toEqual(['first']);
  });

  it('shows three printers at a time', () => {
    const printers = ['a', 'b', 'c', 'd'].map((id) => machine(id));
    const names = (turn: number) => printersOnTurn(printers, turn).map(({ name }) => name);
    expect(names(0)).toEqual(['a', 'b', 'c']);
    expect(names(1)).toEqual(['d', 'a', 'b']);
  });
});

describe('the sequence', () => {
  const scenes = [
    { kind: 'machines' as const, seconds: 5 },
    { kind: 'live' as const, seconds: 5 },
    { kind: 'machines' as const, seconds: 5 },
  ];

  it('skips scenes without content', () => {
    const available = { ...ALL, live: false };
    const sequence = { scenes, languageSeconds: 30 };
    const first = firstPosition(sequence, available);
    const second = nextPosition(sequence, available, first);
    const third = nextPosition(sequence, available, second);
    expect([first, second, third].map(({ index }) => index)).toEqual([0, 2, 0]);
    expect([first, second, third].map(({ turn }) => turn)).toEqual([0, 1, 2]);
  });

  it('has no scene while none has content and starts again when one gets some', () => {
    const nothing = { ...ALL, machines: false, live: false };
    const empty = firstPosition({ scenes, languageSeconds: 30 }, nothing);
    expect(empty.index).toBe(-1);
    expect(nextPosition({ scenes, languageSeconds: 30 }, { ...nothing, live: true }, empty).index).toBe(1);
  });
});

describe('the language', () => {
  /** The languages of the scenes in each round, such as `de de en`. */
  const rounds = (seconds: number[], languageSeconds: number, count: number) => {
    const sequence = { scenes: seconds.map((item) => ({ kind: 'machines' as const, seconds: item })), languageSeconds };
    let position = firstPosition(sequence, ALL);
    return Array.from({ length: count }, () =>
      seconds
        .map(() => {
          const language = languageOf({ languages: 'both' }, position);
          position = nextPosition(sequence, ALL, position);
          return language;
        })
        .join(' '),
    );
  };

  it('changes with the first scene after the set time', () => {
    expect(rounds([20, 20, 20, 20], 30, 2)).toEqual(['de de en en', 'en en de de']);
  });

  it('shows every scene in the other language in the next round, also where the time alone would not', () => {
    expect(rounds([30, 30], 30, 3)).toEqual(['de en', 'en de', 'de en']);
    expect(rounds([30, 30, 30], 30, 3)).toEqual(['de en de', 'en de en', 'de en de']);
  });

  it('keeps one language for rounds shorter than the set time', () => {
    expect(rounds([10, 10], 30, 5)).toEqual(['de de', 'de de', 'en en', 'en en', 'de de']);
  });

  it('stays the same when the poster has only one', () => {
    const position = firstPosition({ scenes: [{ kind: 'machines', seconds: 5 }], languageSeconds: 10 }, ALL);
    expect(languageOf({ languages: 'en' }, position)).toBe('en');
  });
});

describe('the calendar', () => {
  const calendar = {
    from: '2026-12-01',
    to: '2027-02-01',
    holidays: [{ date: '2026-12-25', name: 'Christtag' }],
    breaks: [{ name: 'Weihnachtsferien', startsOn: '2026-12-24', endsOn: '2027-01-06' }],
    openDays: [
      openDay('2026-12-23T08:00:00Z', '2026-12-23T11:00:00Z'),
      openDay('2027-01-07T15:00:00Z', '2027-01-07T18:00:00Z'),
    ],
    events: [],
  } as unknown as NonNullable<RenderData['calendar']>;
  const { days, breaks } = posterCalendar(calendar, NOW, 'Europe/Vienna');
  const on = (key: string) => days.find((day) => day.key === key);

  it('covers four weeks from this Monday', () => {
    expect([days.length, days[0].key, days[27].key]).toEqual([28, '2026-12-21', '2027-01-17']);
  });

  it('marks today as past once its open day is over', () => {
    expect(on('2026-12-23')).toMatchObject({
      today: true,
      past: true,
      open: { start: { hour: 9 }, end: { hour: 12 } },
    });
    expect(on('2027-01-07')).toMatchObject({ past: false, onBreak: false, open: { start: { hour: 16 } } });
    expect(on('2026-12-25')).toMatchObject({ holiday: 'Christtag', onBreak: true, open: null });
  });

  it('writes the name of a break into the week it covers best', () => {
    expect(breaks).toEqual([{ name: 'Weihnachtsferien', week: 1, firstColumn: 0, lastColumn: 6 }]);
  });
});
