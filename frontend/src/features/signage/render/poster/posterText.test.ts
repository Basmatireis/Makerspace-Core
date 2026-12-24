import { describe, expect, it } from 'vitest';
import { wallTime } from '../dates';
import { counterText, durationText, headlineDate, holidayName, hoursText, linesIn, textIn } from './posterText';

const at = (instant: string) => wallTime(instant, 'Europe/Vienna');
const start = at('2027-01-07T15:00:00Z');

describe('poster texts', () => {
  it('writes dates and hours in both languages', () => {
    expect([headlineDate(start, 'de'), headlineDate(start, 'en')]).toEqual(['Do 7. Jän', 'Thu 7 Jan']);
    expect(hoursText(start, at('2027-01-07T18:00:00Z'), 'de')).toBe('16–19 Uhr');
    expect(hoursText(start, at('2027-01-07T18:00:00Z'), 'en')).toBe('16:00–19:00');
    expect(hoursText(start, at('2027-01-07T18:30:00Z'), 'de')).toBe('16–19:30 Uhr');
  });

  it('writes durations', () => {
    expect(durationText(72)).toBe('1 h 12 min');
    expect(durationText(9)).toBe('9 min');
    expect(counterText(63.4)).toBe('1:03 h');
  });

  it('translates known holidays and keeps the others', () => {
    expect(holidayName('Christtag', 'en')).toBe('Christmas');
    expect(holidayName('Christtag', 'de')).toBe('Christtag');
    expect(holidayName('Betriebsausflug', 'en')).toBe('Betriebsausflug');
  });

  it('uses the other language for a missing translation', () => {
    expect(textIn({ de: 'Nähen.', en: '' }, 'en')).toBe('Nähen.');
    expect(linesIn({ de: 'Hier\ngemacht.', en: 'Made\nhere.' }, 'en')).toEqual(['Made', 'here.']);
  });
});
