import { afterEach, describe, expect, it } from 'vitest';
import start from '../../public/start.js?raw';
import app from './App.tsx?raw';

const root = document.documentElement;

function open(path: string) {
  window.history.replaceState(null, '', path);
  // The file runs the way index.html runs it.
  new Function(start)();
  return { frame: root.dataset.start, dark: root.classList.contains('cds--g100') };
}

describe('start.js', () => {
  afterEach(() => {
    delete root.dataset.start;
    root.classList.remove('cds--g100');
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('shows the frame of the staff application only for its pages', () => {
    for (const path of ['/', '/dashboard', '/events/0198', '/profile', '/settings/roles'])
      expect(open(path).frame).toBe('app');
  });

  // Routes with a leading slash are the ones outside the staff application.
  it.each([...app.matchAll(/path="(\/[^"]+)"/g)].map((match) => match[1]))('leaves the frame out on %s', (route) => {
    expect(open(route.replace(/:\w+|\*/g, 'abc')).frame).toBe('page');
  });

  it('follows the chosen color scheme, except on pages that are always light', () => {
    localStorage.setItem('makerspace.colorScheme', 'dark');
    expect(open('/dashboard').dark).toBe(true);
    root.classList.remove('cds--g100');
    expect(open('/login').dark).toBe(true);
    root.classList.remove('cds--g100');
    expect(open('/kiosk').dark).toBe(false);
  });
});
