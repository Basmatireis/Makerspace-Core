// Runs before the application has loaded and picks the first frame of index.html: the frame of the staff application,
// or only a loading note on sign-in, kiosk and public pages. Keep the paths in line with src/app/App.tsx.
(() => {
  const root = document.documentElement;
  const is = (paths) => new RegExp(`^/(${paths})(/|$)`).test(location.pathname);
  // Pages that keep their own light styling (no ColorSchemeRoot).
  const light = is('kiosk|terminal|survey|u|legal|legal-and-privacy|events/(public|registration|signup)');
  const standalone =
    light ||
    is(
      'login|reset-password|sign-in-link|complete-invitation|verify-email|lab-rules/confirm|prints|notification-settings|open-notification',
    );
  root.dataset.start = standalone ? 'page' : 'app';
  if (light) return;
  let scheme = null;
  try {
    // The same setting as src/app/colorScheme.ts.
    scheme = localStorage.getItem('makerspace.colorScheme');
  } catch {
    // Storage may be blocked; the system setting applies.
  }
  if (scheme === 'dark' || (scheme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches))
    root.classList.add('cds--g100');
})();
