import { describe, expect, it } from 'vitest';
import {
  amountToDecimal,
  decimalToAmount,
  digitsToClock,
  fitStartDigits,
  minutesToDigits,
  startFromDigits,
  typeAmount,
} from './timeDigits';

describe('kiosk time and amount entry', () => {
  it('reads digits from the right like a microwave', () => {
    expect(digitsToClock('930')).toEqual({ hours: 9, minutes: 30 });
    expect(digitsToClock('1430')).toEqual({ hours: 14, minutes: 30 });
    expect(digitsToClock('')).toEqual({ hours: 0, minutes: 0 });
    expect(minutesToDigits(95)).toBe('135');
  });

  it('takes a start later than now as yesterday', () => {
    const now = new Date(2026, 10, 27, 10, 0);
    expect(startFromDigits('0900', now).getDate()).toBe(27);
    expect(startFromDigits('2300', now).getDate()).toBe(26);
  });

  it('moves the start back so an already-done run never ends in the future', () => {
    const now = new Date(2026, 10, 27, 10, 2);
    expect(fitStartDigits('0800', 60, now)).toBe('0800');
    expect(fitStartDigits('0930', 60, now)).toBe('0900');
  });

  it('types amounts with a decimal comma', () => {
    let digits = '';
    for (const key of ['0', '1', '2', ',', '5', ',', '0', '0', '1']) digits = typeAmount(digits, key);
    expect(digits).toBe('12,500');
    expect(amountToDecimal('12,5')).toBe('12.5');
    expect(amountToDecimal('0')).toBeNull();
    expect(amountToDecimal('3,')).toBe('3');
    expect(decimalToAmount('64.500')).toBe('64,5');
    expect(decimalToAmount('25.000')).toBe('25');
  });
});
