import { describe, expect, it } from 'vitest';
import { dayRangeText, inPeriod, parsePreset, periodInstants, resolvePeriod, type PeriodPreset } from './period';

describe('period', () => {
  const now = new Date('2026-11-03T10:00:00Z');
  it('resolves today, the week from Monday and the month as whole days', () => {
    expect(resolvePeriod('today', '', '', now)).toMatchObject({
      from: '2026-11-03',
      to: '2026-11-03',
      note: '3 Nov 2026',
    });
    expect(resolvePeriod('week', '', '', now)).toMatchObject({ from: '2026-11-02', to: '2026-11-03' });
    expect(resolvePeriod('month', '', '', now)).toMatchObject({ label: 'This month', note: '1 – 3 Nov 2026' });
  });
  it('treats all time as unbounded and an invalid custom range as all time', () => {
    expect(resolvePeriod('all', '', '', now)).toMatchObject({ from: null, to: null, note: 'up to now' });
    expect(resolvePeriod('custom', '2026-11-05', '2026-11-01', now).preset).toBe('all');
    expect(resolvePeriod('custom', '2026-10-28', '2026-11-02', now)).toMatchObject({
      label: 'Custom range',
      note: '28 Oct – 2 Nov 2026',
    });
  });
  it('names ranges across years and turns days into Vienna instants', () => {
    expect(dayRangeText('2025-12-28', '2026-01-03')).toBe('28 Dec 2025 – 3 Jan 2026');
    expect(periodInstants({ from: '2026-11-01', to: '2026-11-03' })).toEqual({
      from: '2026-10-31T23:00:00.000Z',
      to: '2026-11-03T23:00:00.000Z',
    });
    expect(periodInstants({ from: null, to: null })).toEqual({});
  });
  it('knows the months and semesters around the day', () => {
    const days = (preset: PeriodPreset, day: string, coming = false) => {
      const { from, to } = resolvePeriod(preset, '', '', new Date(`${day}T10:00:00Z`), coming);
      return [from, to];
    };
    expect(days('last-month', '2027-01-02')).toEqual(['2026-12-01', '2026-12-31']);
    expect(days('next-month', '2027-01-31', true)).toEqual(['2027-02-01', '2027-02-28']);
    // Winter runs from October to the end of February, summer from March to the end of September.
    expect(days('semester', '2027-01-02')).toEqual(['2026-10-01', '2027-01-02']);
    expect(days('semester', '2027-01-02', true)).toEqual(['2026-10-01', '2027-02-28']);
    expect(days('semester', '2027-04-10', true)).toEqual(['2027-03-01', '2027-09-30']);
    expect(days('last-semester', '2027-01-02')).toEqual(['2026-03-01', '2026-09-30']);
    expect(days('last-semester', '2028-03-01')).toEqual(['2027-10-01', '2028-02-29']);
  });
  it('shows the rest of a current period only for things to come', () => {
    expect(resolvePeriod('week', '', '', now, true)).toMatchObject({ from: '2026-11-02', to: '2026-11-08' });
    expect(resolvePeriod('month', '', '', now, true)).toMatchObject({ from: '2026-11-01', to: '2026-11-30' });
  });
  it('takes a custom range with one day, also from a link that names only the days', () => {
    expect(parsePreset(null, '2026-10-28')).toBe('custom');
    expect(parsePreset('nonsense')).toBe('all');
    const open = resolvePeriod('custom', '2026-10-28', '', now);
    expect(open).toMatchObject({ from: '2026-10-28', to: null, note: 'From 28 Oct 2026' });
    expect(periodInstants(open)).toEqual({ from: '2026-10-27T23:00:00.000Z' });
    expect(inPeriod(open, '2026-10-27T22:59:00Z')).toBe(false);
    expect(inPeriod(open, '2026-10-27T23:00:00Z')).toBe(true);
    expect(resolvePeriod('custom', '', '2026-10-28', now).note).toBe('Until 28 Oct 2026');
  });
});
