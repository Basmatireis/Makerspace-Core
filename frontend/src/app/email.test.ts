import { describe, expect, it } from 'vitest';
import { isEmailAddress } from './email';

describe('isEmailAddress', () => {
  it.each(['name@example.org', 'first.last+kiosk@student.tugraz.at', ' a.b@sub.example.co.uk ', "o'brien@example.ie"])(
    'accepts %s',
    (value) => expect(isEmailAddress(value)).toBe(true),
  );

  it.each([
    '',
    'hauke.noel',
    'name@host',
    'name@example.c',
    'name@example.123',
    'a@b..de',
    'x@@example.org',
    'a@b@example.org',
    '.name@example.org',
    'name.@example.org',
    'na..me@example.org',
    'name @example.org',
    'name@-example.org',
    'name@example-.org',
    'name@example.org.',
  ])('rejects %s', (value) => expect(isEmailAddress(value)).toBe(false));
});
