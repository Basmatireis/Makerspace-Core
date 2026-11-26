import { useEffect, useState } from 'react';
import { BrandMark } from '../../app/BrandMark';
import { useBranding } from '../../features/branding/branding';
import { LegalLinks } from '../../features/branding/LegalLinks';
import type { Nav, Screen } from './screens';
import { Home } from './Home';
import { PresenceList } from './PresenceList';
import { StaffPin } from './StaffAccess';
import { StaffHeader, StaffMenu, Done } from './StaffMenu';
import { NewJob } from './NewJob';
import { Jobs } from './Jobs';
import { JobDetail } from './JobDetail';
import { ClaimRun } from './ClaimRun';
import { Machines } from './Machines';
import { NewSpool } from './NewSpool';
import { PriceLookup } from './PriceLookup';
import { PersonScreen } from './PersonScreen';
import { UploadScreen } from './UploadScreen';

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
  const inStaffArea = ['staff-menu', 'jobs', 'job', 'new-job', 'claim-run', 'machines', 'new-spool'].includes(
    screen.kind,
  );
  // The PIN unlocks the staff area for the tablet; who acts is asked only in the steps that record a person.
  // A result screen after a staff action (the area is still unlocked) belongs to the staff area too.
  const staffDone = screen.kind === 'done' && unlocked;
  const staffScreen = inStaffArea || staffDone || screen.kind === 'staff-pin';
  // The staff area and the price lookup use the whole width; the presence list is for checking in and out.
  const fullWidth = staffScreen || screen.kind === 'price';
  const visible: Screen = inStaffArea && !unlocked ? { kind: 'staff-pin' } : screen;

  return (
    <main className={fullWidth ? 'tablet proto-tablet--staff' : 'tablet'}>
      {(inStaffArea || staffDone) && unlocked ? (
        <StaffHeader nav={nav} showMenu={visible.kind !== 'staff-menu'} now={now} />
      ) : (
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
      )}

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
            {visible.kind === 'staff-menu' && <StaffMenu nav={nav} />}
            {visible.kind === 'jobs' && <Jobs nav={nav} />}
            {visible.kind === 'job' && <JobDetail nav={nav} jobId={visible.jobId} />}
            {visible.kind === 'new-job' && <NewJob nav={nav} />}
            {visible.kind === 'claim-run' && <ClaimRun nav={nav} runId={visible.runId} />}
            {visible.kind === 'machines' && <Machines nav={nav} />}
            {visible.kind === 'new-spool' && <NewSpool nav={nav} prefill={visible.prefill} />}
          </div>
        )}
        {visible.kind === 'done' && <Done screen={visible} nav={nav} />}
        {visible.kind === 'price' && <PriceLookup nav={nav} />}
        {visible.kind === 'person' && <PersonScreen nav={nav} personId={visible.personId} />}
        {visible.kind === 'upload' && <UploadScreen nav={nav} personId={visible.personId} />}
      </section>

      {/* The staff area (from the PIN on) uses the whole width; the presence list is for visitors. */}
      {!fullWidth && <PresenceList onSelect={(personId) => setScreen({ kind: 'person', personId })} />}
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
