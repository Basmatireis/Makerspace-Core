import { Button, ClickableTile } from '@carbon/react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Camera, CheckmarkFilled, Add, Login, Locked, Printer, Run as RunIcon } from '@carbon/icons-react';
import { useIdleCountdown } from '../../features/kiosk/components/useIdleCountdown';
import type { Nav, Screen } from './screens';

const lockSeconds = 60;

// Bar of the staff area (unlocked by the tablet's PIN, no person yet): the way back to the staff menu, a manual lock and, in the last 15 seconds, the auto-lock countdown. Any touch resets it.
export function StaffBar({ nav, showMenu }: { nav: Nav; showMenu: boolean }) {
  const left = useIdleCountdown(nav.home, lockSeconds);
  return (
    <div className="proto-staffbar">
      <div>
        <p className="proto-staffbar__who">Staff area</p>
        {left <= 15 && <p className="proto-staffbar__idle">Locks in {Math.max(left, 0)} s</p>}
      </div>
      <div className="proto-staffbar__actions">
        {showMenu && (
          <Button kind="ghost" size="md" renderIcon={ArrowLeft} onClick={() => nav.go({ kind: 'staff-menu' })}>
            Staff menu
          </Button>
        )}
        <Button kind="tertiary" size="md" renderIcon={Locked} onClick={nav.home}>
          Lock
        </Button>
      </div>
    </div>
  );
}

// "Sign in" leaves the kiosk for the app's own sign-in page (/login) right away; the others are staff screens.
const entries: Array<{ title: string; text: string; icon: typeof Login; screen: Screen | 'login' }> = [
  { title: 'Sign in', text: 'Log in to the app', icon: Login, screen: 'login' },
  { title: 'New job', text: 'Create a machine job', icon: Add, screen: { kind: 'new-job' } },
  { title: 'Claim run', text: 'Claim unassigned runs', icon: RunIcon, screen: { kind: 'claim-run' } },
  { title: 'Machines & spools', text: 'Mount, unmount, new spool', icon: Printer, screen: { kind: 'machines' } },
  {
    title: 'Camera calibration',
    text: 'Frame and light for photos',
    icon: Camera,
    screen: { kind: 'camera-calibration' },
  },
];

export function StaffMenu({ nav }: { nav: Nav }) {
  const navigate = useNavigate();
  return (
    <div className="proto-menu">
      {entries.map((entry) => (
        <ClickableTile
          key={entry.title}
          className="proto-menu__tile"
          onClick={() =>
            entry.screen === 'login' ? void navigate('/login', { state: { origin: 'kiosk' } }) : nav.go(entry.screen)
          }
        >
          <entry.icon size={32} className="proto-menu__icon" aria-hidden="true" />
          <span className="proto-menu__title">{entry.title}</span>
          <span className="proto-menu__text">{entry.text}</span>
        </ClickableTile>
      ))}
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
