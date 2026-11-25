import { useEffect, useState } from 'react';
import { BrandMark } from '../../app/BrandMark';
import { useBranding } from '../../features/branding/branding';
import { LegalLinks } from '../../features/branding/LegalLinks';
import { useProto } from './protoState';
import type { Nav, Screen } from './screens';
import { Home } from './Home';
import { PresenceList } from './PresenceList';
import { StaffPin, StaffWho } from './StaffAccess';
import { StaffBar, StaffMenu, StaffSignIn, Done } from './StaffMenu';
import { NewJob } from './NewJob';
import { ClaimRun } from './ClaimRun';
import { Machines } from './Machines';
import { NewSpool } from './NewSpool';
import { PriceLookup } from './PriceLookup';
import { PersonScreen } from './PersonScreen';
import { UploadScreen } from './UploadScreen';

// The entrance tablet with its new screens. Which screen is showing and who unlocked the staff area is local state;
// everything else is the shared mock state.
export function Kiosk() {
  const branding = useBranding();
  const proto = useProto();
  const [screen, setScreen] = useState<Screen>({ kind: 'home' });
  const [staffId, setStaffId] = useState<string | null>(null);
  const now = useClock();

  const nav: Nav = {
    go: setScreen,
    home: () => {
      setStaffId(null);
      setScreen({ kind: 'home' });
    },
  };
  const staff = proto.people.find((person) => person.id === staffId) ?? null;
  const inStaffArea = ['staff-menu', 'new-job', 'claim-run', 'machines', 'new-spool'].includes(screen.kind);
  // A staff screen without an identified person has no business being open.
  const visible: Screen = inStaffArea && !staff ? { kind: 'staff-who' } : screen;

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
        {visible.kind === 'staff-pin' && <StaffPin nav={nav} />}
        {visible.kind === 'staff-who' && <StaffWho nav={nav} onPick={setStaffId} />}
        {visible.kind === 'staff-signin' && <StaffSignIn nav={nav} />}
        {inStaffArea && staff && (
          <div className="proto-staff">
            <StaffBar staff={staff} nav={nav} />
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
