import { Button, ClickableTile } from '@carbon/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckmarkFilled,
  Add,
  Login,
  Locked,
  Printer,
  Run as RunIcon,
} from '@carbon/icons-react';
import { useIdleCountdown } from '../../features/kiosk/components/useIdleCountdown';
import type { Nav, Screen } from './screens';

const lockSeconds = 60;

// Bar of the staff area (unlocked by the tablet's PIN, no person yet): a manual lock and, in the last 15 seconds, the auto-lock countdown. Any touch resets it.
export function StaffBar({ nav }: { nav: Nav }) {
  const left = useIdleCountdown(nav.home, lockSeconds);
  return (
    <div className="proto-staffbar">
      <div>
        <p className="proto-staffbar__who">Staff area</p>
        {left <= 15 && <p className="proto-staffbar__idle">Locks in {Math.max(left, 0)} s</p>}
      </div>
      <Button kind="tertiary" size="lg" renderIcon={Locked} onClick={nav.home}>
        Lock
      </Button>
    </div>
  );
}

export function BackToMenu({ nav }: { nav: Nav }) {
  return (
    <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={() => nav.go({ kind: 'staff-menu' })}>
      Staff menu
    </Button>
  );
}

const entries: Array<{ title: string; text: string; icon: typeof Login; screen: Screen }> = [
  { title: 'Sign in', text: 'Log in to the app', icon: Login, screen: { kind: 'staff-signin' } },
  { title: 'New job', text: 'Create a machine job', icon: Add, screen: { kind: 'new-job' } },
  { title: 'Claim run', text: 'Claim unassigned runs', icon: RunIcon, screen: { kind: 'claim-run' } },
  { title: 'Machines & spools', text: 'Mount, unmount, new spool', icon: Printer, screen: { kind: 'machines' } },
];

export function StaffMenu({ nav }: { nav: Nav }) {
  return (
    <div className="proto-menu">
      {entries.map((entry) => (
        <ClickableTile
          key={entry.title}
          className="proto-menu__tile"
          renderIcon={ArrowRight}
          onClick={() => nav.go(entry.screen)}
        >
          <entry.icon size={32} className="proto-menu__icon" aria-hidden="true" />
          <span className="proto-menu__title">{entry.title}</span>
          <span className="proto-menu__text">{entry.text}</span>
        </ClickableTile>
      ))}
    </div>
  );
}

export function StaffSignIn({ nav }: { nav: Nav }) {
  useIdleCountdown(nav.home);
  return (
    <div className="tablet-identify">
      <div className="tablet-identify__header">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={() => nav.go({ kind: 'staff-menu' })}>
          Back
        </Button>
      </div>
      <h1 className="tablet-identify__title">Sign in to the app</h1>
      <p className="tablet-home__lead">This opens /login. Sign in with your own account to use the full app.</p>
      <Button size="2xl" renderIcon={Login} className="tablet-submit" onClick={() => undefined}>
        Continue to sign-in
      </Button>
    </div>
  );
}

export function Done({ screen, nav }: { screen: Extract<Screen, { kind: 'done' }>; nav: Nav }) {
  useIdleCountdown(nav.home);
  return (
    <div className="tablet-result">
      <CheckmarkFilled className="tablet-result__icon" size={64} />
      <h1 className="tablet-result__title">{screen.title}</h1>
      <p className="tablet-result__lead">{screen.text}</p>
      <div className="proto-done__actions">
        <Button size="xl" onClick={() => nav.go(screen.primary.screen)}>
          {screen.primary.label}
        </Button>
        {screen.secondary && (
          <Button size="xl" kind="tertiary" onClick={() => nav.go(screen.secondary!.screen)}>
            {screen.secondary.label}
          </Button>
        )}
      </div>
    </div>
  );
}
