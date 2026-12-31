/**
 * Staying signed in on this device, chosen on the sign-in page. It waits in this tab's storage until a session exists,
 * because some ways to sign in leave the page (identity providers) or take a second step.
 */
const storageKey = 'makerspace.staySignedIn';

export function staySignedInWanted(): boolean {
  try {
    return sessionStorage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
}

export function wantStaySignedIn(wanted: boolean): void {
  try {
    if (wanted) sessionStorage.setItem(storageKey, '1');
    else sessionStorage.removeItem(storageKey);
  } catch {
    // Storage may be blocked; the session then ends as usual.
  }
}

export const forDays = (days: number) => (days === 1 ? 'for 1 day' : `for ${days} days`);
