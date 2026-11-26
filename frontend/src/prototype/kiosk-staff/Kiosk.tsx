import { lazy, Suspense, useEffect, useState } from 'react';
import { FullPageLoading } from '../../app/PageState';
import { BrandMark } from '../../app/BrandMark';
import { useBranding } from '../../features/branding/branding';
import { LegalLinks } from '../../features/branding/LegalLinks';
import type { Nav, Screen } from './screens';
import { Home } from './Home';
import { PresenceList } from './PresenceList';
import { StaffPin } from './StaffAccess';
import { StaffBar, StaffMenu, Done } from './StaffMenu';
import { NewJob } from './NewJob';
import { ClaimRun } from './ClaimRun';
import { Machines } from './Machines';
import { NewSpool } from './NewSpool';
import { PriceLookup } from './PriceLookup';
import { PersonScreen } from './PersonScreen';
import { UploadScreen } from './UploadScreen';

// The kiosk's real calibration screen, started from the staff area instead of from Settings on another device.
const CameraCalibrationScreen = lazy(() =>
  import('../../features/kiosk/camera/CameraCalibrationScreen').then((module) => ({
    default: module.CameraCalibrationScreen,
  })),
);

// The entrance tablet with its new screens. Which screen is showing and whether the staff area is unlocked is local state;
// everything else is the shared mock state.
export function Kiosk() {
  const branding = useBranding();
  const [screen, setScreen] = useState<Screen>({ kind: 'home' });
  const [unlocked, setUnlocked] = useState(false);
  const now = useClock();

  const nav: Nav = {
    go: setScreen,
    home: () => {
      setUnlocked(false);
      setScreen({ kind: 'home' });
    },
  };
  const inStaffArea = ['staff-menu', 'new-job', 'claim-run', 'machines', 'new-spool', 'camera-calibration'].includes(
    screen.kind,
  );
  // The PIN unlocks the staff area for the tablet; who acts is asked only in the steps that record a person.
  const visible: Screen = inStaffArea && !unlocked ? { kind: 'staff-pin' } : screen;

  if (visible.kind === 'camera-calibration')
    return (
      <Suspense fallback={<FullPageLoading label="Loading camera calibration" />}>
        <CameraCalibrationScreen
          camera={undefined}
          expiresAt={new Date(Date.now() + 10 * 60_000).toISOString()}
          onDone={() => setScreen({ kind: 'staff-menu' })}
        />
      </Suspense>
    );

  return (
    <main className="tablet">
      <header className="tablet-header">
        <div className="tablet-header__brand">
          <BrandMark kind="logo" className="tablet-header__logo" />
          <div>
            <p className="tablet-header__name">{branding.identity.displayName}</p>
            <p className="tablet-header__device">Entrance tablet</p>
          </div>
        </div>
        <LegalLinks className="tablet-header__legal" />
        <div className="tablet-header__time">
          <p className="tablet-header__date">
            {now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <p className="tablet-header__clock" aria-label="Current time">
            {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>
      </header>

      <section className="tablet-main" aria-live="polite">
        {visible.kind === 'home' && <Home nav={nav} />}
        {visible.kind === 'staff-pin' && (
          <StaffPin
            nav={nav}
            onUnlock={() => {
              setUnlocked(true);
              setScreen({ kind: 'staff-menu' });
            }}
          />
        )}
        {inStaffArea && unlocked && (
          <div className="proto-staff">
            <StaffBar nav={nav} showMenu={visible.kind !== 'staff-menu'} />
            {visible.kind === 'staff-menu' && <StaffMenu nav={nav} />}
            {visible.kind === 'new-job' && <NewJob nav={nav} />}
            {visible.kind === 'claim-run' && <ClaimRun nav={nav} />}
            {visible.kind === 'machines' && <Machines nav={nav} />}
            {visible.kind === 'new-spool' && <NewSpool nav={nav} prefill={visible.prefill} />}
          </div>
        )}
        {visible.kind === 'done' && <Done screen={visible} nav={nav} />}
        {visible.kind === 'price' && <PriceLookup nav={nav} />}
        {visible.kind === 'person' && <PersonScreen nav={nav} personId={visible.personId} />}
        {visible.kind === 'upload' && <UploadScreen nav={nav} personId={visible.personId} />}
      </section>

      <PresenceList onSelect={(personId) => setScreen({ kind: 'person', personId })} />
    </main>
  );
}

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
