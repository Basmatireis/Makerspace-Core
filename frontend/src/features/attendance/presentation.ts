const methodLabels: Record<string, string> = {
  pin: 'With a PIN at the kiosk',
  password: 'With a password at the kiosk',
  email_code: 'With an emailed code at the kiosk',
  supervisor: 'Checked in by the team',
  oidc: 'With single sign-on',
  nfc: 'With a card',
  enrollment: 'New registration at the kiosk',
};

export function checkInMethodLabel(method: string) {
  return methodLabels[method] ?? method;
}

/** "just now", "35 min" or "2 h 15 min" since the check-in. */
export function stayLabel(checkedInAt: string, now: number): string {
  const minutes = Math.floor((now - new Date(checkedInAt).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`;
}

export const fileCount = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;
