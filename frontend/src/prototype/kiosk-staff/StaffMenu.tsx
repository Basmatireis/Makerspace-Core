import { Button, Modal } from '@carbon/react';
import { useInactivityPrompt } from '../../features/visitor/useInactivityPrompt';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckmarkFilled, ListBoxes, Login, Locked, Printer } from '@carbon/icons-react';
import { useIdleCountdown } from '../../features/kiosk/components/useIdleCountdown';
import type { Nav, Screen } from './screens';

const idleSeconds = 45;
const graceSeconds = 15;

/**
 * The top bar while the staff area is open, in place of the kiosk header: Staff menu and Lock on the left, "Staff
 * area" in the middle, date and time on the right as on the kiosk. Any touch resets the
 * countdown.
 */
export function StaffHeader({ nav, showMenu, now }: { nav: Nav; showMenu: boolean; now: Date }) {
  // Same prompt as visitor enrollment: after a quiet while it asks whether someone is still there and counts down.
  const inactivity = useInactivityPrompt({ idleSeconds: idleSeconds, graceSeconds, onTimeout: nav.home });
  return (
    <header className="tablet-header proto-staffheader">
      <div className="proto-staffbar__actions">
        {showMenu && (
          <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={() => nav.go({ kind: 'staff-menu' })}>
            Staff menu
          </Button>
        )}
        <Button kind="tertiary" size="lg" renderIcon={Locked} onClick={nav.home}>
          Lock
        </Button>
      </div>
      <div className="proto-staffheader__title">
        <p className="proto-staffbar__who">Staff area</p>
      </div>
      <div className="tablet-header__time">
        <p className="tablet-header__date">
          {now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
        <p className="tablet-header__clock" aria-label="Current time">
          {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </p>
      </div>
      <Modal
        open={inactivity.prompting}
        size="sm"
        modalHeading="Are you still there?"
        primaryButtonText="Still here"
        secondaryButtonText="Lock now"
        onRequestSubmit={inactivity.confirm}
        onRequestClose={inactivity.confirm}
        onSecondarySubmit={nav.home}
      >
        {inactivity.prompting && (
          <p role="timer">The staff area locks in {inactivity.secondsLeft} s. Unsaved entries are discarded.</p>
        )}
      </Modal>
    </header>
  );
}

// The staff menu: three large buttons, centred one under the other. "Sign in" leaves the kiosk for the app's own
// sign-in page (/login) right away; Lock sits in the staff header.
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
