import { describe, expect, it } from 'vitest';
import { shopLinkProblem } from './financeModel';

describe('shopLinkProblem', () => {
  it('accepts https and bare shop addresses', () => {
    expect(shopLinkProblem('')).toBe(true);
    expect(shopLinkProblem('3djake.com')).toBe(true);
    expect(shopLinkProblem('https://3djake.com/filament')).toBe(true);
  });

  it('says what is wrong with other links', () => {
    expect(shopLinkProblem('http://3djake.com')).toBe('Use https:// instead of http://.');
    expect(shopLinkProblem('ftp://3djake.com')).toMatch(/https:\/\/shop.example/);
    expect(shopLinkProblem('3djake .com')).toBe('A web address has no spaces.');
  });
});
