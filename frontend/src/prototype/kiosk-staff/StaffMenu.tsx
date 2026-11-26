import { Button } from '@carbon/react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckmarkFilled, ListBoxes, Login, Locked, Printer } from '@carbon/icons-react';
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
        {showMenu && (
          <Button kind="tertiary" size="md" renderIcon={Locked} onClick={nav.home}>
            Lock
          </Button>
        )}
      </div>
    </div>
  );
}

// The staff menu: four large buttons, centred one under the other. "Sign in" leaves the kiosk for the app's own
// sign-in page (/login) right away, "Lock" returns to the start screen.
export function StaffMenu({ nav }: { nav: Nav }) {
  const navigate = useNavigate();
  return (
    <div className="proto-menu">
      <Button className="proto-menu__button" size="2xl" renderIcon={ListBoxes} onClick={() => nav.go({ kind: 'jobs' })}>
        Jobs & runs
      </Button>
      <Button
        className="proto-menu__button"
        size="2xl"
        renderIcon={Printer}
        onClick={() => nav.go({ kind: 'machines' })}
      >
        Machines & spools
      </Button>
      <Button
        className="proto-menu__button"
        kind="secondary"
        size="2xl"
        renderIcon={Login}
        onClick={() => void navigate('/login', { state: { origin: 'kiosk' } })}
      >
        Sign in
      </Button>
      <Button className="proto-menu__button" kind="tertiary" size="2xl" renderIcon={Locked} onClick={nav.home}>
        Lock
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
