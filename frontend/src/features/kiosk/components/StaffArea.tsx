import { Button, InlineLoading, Modal } from '@carbon/react';
import { ArrowLeft, ListBoxes, Locked, Login, Printer } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getTerminalStaffSession, lockTerminalStaff } from '../../../api/generated/attendance/attendance';
import { ApiError } from '../../../api/http-client';
import { useLatestCallback } from '../../../app/useLatestCallback';
import { useInactivityPrompt } from '../../visitor/useInactivityPrompt';

// After this long without a touch the staff area asks whether someone is still there, then locks after the grace.
const idleSeconds = 45;
const graceSeconds = 15;
// Jobs & runs brings its own screens and styles; it loads only when a staff member opens it.
const KioskJobsArea = lazy(() => import('../staff/KioskJobsArea'));
// Machines & spools likewise.
const KioskSpoolsArea = lazy(() => import('../staff/spools/KioskSpoolsArea'));

// The server ends an unlock 120 s after its last use; the area checks in well before that while it is open.
const keepAliveMs = 60_000;

/**
 * The unlocked staff area of the kiosk: the staff header replaces the kiosk header and the staff menu (Jobs & runs,
 * Machines & spools, Sign in) fills the page.
 * Leaving it in any way (Lock, the inactivity prompt, Sign in, or the page going away) locks it on the server.
 */
export function StaffArea({ now, onLocked }: { now: Date; onLocked: () => void }) {
  const navigate = useNavigate();
  const locked = useLatestCallback(onLocked);
  const [view, setView] = useState<'menu' | 'jobs' | 'spools'>('menu');
  // The server is the authority: a refused keep-alive (expired, PIN changed, staff tools switched off) locks here too.
  const session = useQuery({
    queryKey: ['kiosk', 'staff-session'],
    queryFn: ({ signal }) => getTerminalStaffSession({ signal }),
    refetchInterval: keepAliveMs,
    retry: false,
    gcTime: 0,
  });
  const refused = session.error instanceof ApiError && (session.error.status === 401 || session.error.status === 403);
  useEffect(() => {
    if (refused) locked();
  }, [refused, locked]);
  useLockOnLeave();

  const inactivity = useInactivityPrompt({ idleSeconds, graceSeconds, onTimeout: locked });
  const stillHere = () => {
    inactivity.confirm();
    void session.refetch();
  };

  return (
    <>
      {/* On the menu Lock is the last entry of the list; on the other screens it sits in the header. */}
      <StaffHeader
        now={now}
        onLock={view === 'menu' ? undefined : locked}
        onMenu={view === 'menu' ? undefined : () => setView('menu')}
      />
      <Modal
        open={inactivity.prompting}
        size="sm"
        modalHeading="Are you still there?"
        primaryButtonText="Still here"
        secondaryButtonText="Lock now"
        onRequestSubmit={stillHere}
        onRequestClose={stillHere}
        onSecondarySubmit={locked}
      >
        {inactivity.prompting && <p role="timer">The staff area locks in {inactivity.secondsLeft} s.</p>}
      </Modal>
      {/* Not a live region: only short status texts (loading, errors) announce themselves. */}
      <section className="tablet-main" aria-label="Staff area">
        {view === 'jobs' ? (
          <Suspense fallback={<InlineLoading description="Loading…" />}>
            <KioskJobsArea onLocked={locked} />
          </Suspense>
        ) : view === 'spools' ? (
          <Suspense fallback={<InlineLoading description="Loading…" />}>
            <KioskSpoolsArea onLocked={locked} />
          </Suspense>
        ) : (
          <div className="tablet-staff-menu">
            <Button
              className="tablet-staff-menu__button"
              size="2xl"
              renderIcon={ListBoxes}
              onClick={() => setView('jobs')}
            >
              Jobs & runs
            </Button>
            <Button
              className="tablet-staff-menu__button"
              size="2xl"
              renderIcon={Printer}
              onClick={() => setView('spools')}
            >
              Machines & spools
            </Button>
            <Button
              className="tablet-staff-menu__button"
              kind="secondary"
              size="2xl"
              renderIcon={Login}
              onClick={() => void navigate('/login', { state: { origin: 'kiosk' } })}
            >
              Sign in
            </Button>
            <Button className="tablet-staff-menu__button" kind="danger" size="2xl" renderIcon={Locked} onClick={locked}>
              Lock
            </Button>
          </div>
        )}
      </section>
    </>
  );
}

/**
 * The top bar of the staff area in place of the kiosk header: Staff menu and Lock (both only away from the menu) on
 * the left, "Staff area" in the middle, date and time on the right as on the kiosk. Lock is red everywhere.
 */
export function StaffHeader({ now, onLock, onMenu }: { now: Date; onLock?: () => void; onMenu?: () => void }) {
  return (
    <header className="tablet-header tablet-staff-header">
      <div className="tablet-staff-header__actions">
        {onMenu && (
          <Button className="tablet-staff-header__menu" size="xl" renderIcon={ArrowLeft} onClick={onMenu}>
            Staff menu
          </Button>
        )}
        {onLock && (
          <Button kind="danger" size="xl" renderIcon={Locked} onClick={onLock}>
            Lock
          </Button>
        )}
      </div>
      <p className="tablet-staff-header__title">Staff area</p>
      <div className="tablet-header__time">
        <p className="tablet-header__date">
          {now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
        <p className="tablet-header__clock" aria-label="Current time">
          {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </p>
      </div>
    </header>
  );
}

/**
 * Locks the staff area on the server when it unmounts. The lock is deferred by a tick so that React's development
 * double mount (unmount and mount again at once) does not lock a fresh unlock. A page that is closed without
 * unmounting is locked by the server's idle timeout.
 */
function useLockOnLeave() {
  const pending = useRef<number | undefined>(undefined);
  useEffect(() => {
    window.clearTimeout(pending.current);
    return () => {
      pending.current = window.setTimeout(() => void lockTerminalStaff().catch(() => undefined), 0);
    };
  }, []);
}
