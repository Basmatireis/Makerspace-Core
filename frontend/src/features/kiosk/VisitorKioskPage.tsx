import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  getTerminalContext,
  listTerminalPresence,
  terminalPublicCheckOut,
} from '../../api/generated/attendance/attendance';
import type {
  KioskNotice,
  PublicPresence,
  TerminalConsentCategory,
  TerminalSurveyOffer,
  Visit,
} from '../../api/generated/models';
import { BrandMark } from '../../app/BrandMark';
import { ErrorState, FullPageLoading } from '../../app/PageState';
import { ApiError, apiErrorCode } from '../../api/http-client';
import { useBranding } from '../branding/branding';
import { LegalLinks } from '../branding/LegalLinks';
import { ConsentScreen } from './components/ConsentScreen';
import { CheckOutScreen } from './components/CheckOutScreen';
import { isRegistrationStarted, type Credentials, type LabRulesNeed } from './components/checkIn';
import { CredentialsScreen } from './components/CredentialsScreen';
import { LabRulesScreen } from './components/LabRulesScreen';
import { HomeScreen } from './components/HomeScreen';
import { KioskPairingScreen } from './KioskPairingScreen';
import { PersonScreen } from './components/PersonScreen';
import { PresencePanel } from './components/PresencePanel';
import { ResultScreen } from './components/ResultScreen';
import { StaffArea } from './components/StaffArea';
import { StaffPinScreen } from './components/StaffPinScreen';
import { SurveyOfferScreen } from './components/SurveyOfferScreen';
import './kiosk.scss';

const presenceKey = ['kiosk', 'presence'] as const;

// Only shown while staff calibrate this tablet, so it stays out of the kiosk's own chunk.
const CameraCalibrationScreen = lazy(() =>
  import('./camera/CameraCalibrationScreen').then(({ CameraCalibrationScreen }) => ({
    default: CameraCalibrationScreen,
  })),
);

// The price lookup brings its own screen and styles; it loads only when someone opens it.
const PriceLookup = lazy(() => import('./price/PriceLookup'));
// Visitor uploads load only on a tablet that takes them, when a person opens them.
const UploadScreen = lazy(() => import('./upload/UploadScreen'));
// The registration of a new visitor brings its own styles, camera and PDF viewer; it loads only when a code opens it.
const VisitorRegistration = lazy(() => import('../visitor/VisitorRegistration'));

type ResultState = {
  kind: 'result';
  mode: 'check-in' | 'check-out';
  displayName: string;
  at: string;
  /** Notices for this person's check-in. */
  notices: KioskNotice[];
};

type Screen =
  | { kind: 'home' }
  | { kind: 'check-in' }
  | { kind: 'check-out'; preselected: string | null }
  /** Check-out with credentials on a kiosk that also checks out by a tap. */
  | { kind: 'check-out-credentials' }
  | { kind: 'lab-rules'; credentials: Credentials; need: LabRulesNeed }
  | { kind: 'consent'; visitId: string; categories: TerminalConsentCategory[]; result: ResultState }
  | { kind: 'survey-offer'; offer: TerminalSurveyOffer; result: ResultState }
  /** The staff PIN of this tablet, and the staff area it unlocks. */
  | { kind: 'staff-pin' }
  | { kind: 'staff' }
  /** An emailed check-in code belonged to nobody yet: the new visitor registers, then is checked in. */
  | { kind: 'register' }
  /** Price lookup for machine time and materials, open to everybody at the tablet. */
  | { kind: 'price' }
  /** A person tapped in the presence list. */
  | { kind: 'person'; visitId: string }
  /** Upload files for a tapped person: the QR code for their phone and what arrived. */
  | { kind: 'upload'; visitId: string }
  | ResultState;

export function VisitorKioskPage() {
  const kiosk = useQuery({
    queryKey: ['kiosk', 'context'],
    queryFn: ({ signal }) => getTerminalContext({ signal }),
    retry: false,
    // Rule notices and a camera calibration started by staff arrive with the context, so the tablet asks again often.
    refetchInterval: 20_000,
  });
  const presence = useQuery({
    queryKey: presenceKey,
    queryFn: ({ signal }) => listTerminalPresence({ signal }),
    refetchInterval: 10_000,
    enabled: kiosk.data !== undefined,
  });
  const queryClient = useQueryClient();
  const branding = useBranding();
  const [screen, setScreen] = useState<Screen>({ kind: 'home' });
  const now = useClock();
  // The calibration window this tablet finished locally, so it leaves the screen before the next context poll.
  const [calibrated, setCalibrated] = useState<string>();
  const publicCheckout = useMutation({
    mutationFn: (visitId: string) => terminalPublicCheckOut(visitId),
    onSuccess: (visit) => {
      const result: ResultState = {
        kind: 'result',
        mode: 'check-out',
        displayName: visit.displayName,
        at: visit.checkedOutAt ?? new Date().toISOString(),
        notices: [],
      };
      // After a tap the answers are stored anonymously; Send by e-mail goes to the tapped person.
      setScreen(visit.surveyOffer ? { kind: 'survey-offer', offer: visit.surveyOffer, result } : result);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: presenceKey }),
  });

  // Stable identity: the pairing loop restarts whenever this callback changes.
  const { refetch: refetchContext } = kiosk;
  const paired = useCallback(() => void refetchContext(), [refetchContext]);

  if (kiosk.isPending) return <FullPageLoading label="Loading visitor kiosk" />;
  // 404: this browser has no kiosk credential, so it offers a pairing code instead of an error.
  if (!kiosk.data && kiosk.error instanceof ApiError && kiosk.error.status === 404)
    return <KioskPairingScreen onPaired={paired} />;
  // A failed refresh keeps the last known context on screen.
  if (!kiosk.data)
    return (
      <main className="public-page">
        {apiErrorCode(kiosk.error) === 'device_not_kiosk' ? (
          // Registered, but not as a kiosk: pairing again would replace this device's credential.
          <ErrorState
            title="Not set up as a kiosk"
            message="This device is registered in Makerspace Core but not as an entrance kiosk. Change its Used as setting under Settings › Devices & sessions › Managed devices, or open the staff sign-in instead."
            onRetry={() => void kiosk.refetch()}
          />
        ) : (
          <ErrorState
            title="Kiosk unavailable"
            message="This browser is not registered as an entrance kiosk."
            onRetry={() => void kiosk.refetch()}
          />
        )}
      </main>
    );

  const context = kiosk.data;
  const calibrationUntil = context.cameraCalibrationExpiresAt;
  if (
    calibrationUntil &&
    calibrationUntil !== calibrated &&
    new Date(calibrationUntil) > now &&
    context.capabilities.includes('camera')
  )
    return (
      <Suspense fallback={<FullPageLoading label="Loading camera calibration" />}>
        <CameraCalibrationScreen
          camera={context.camera}
          expiresAt={calibrationUntil}
          onDone={() => {
            setCalibrated(calibrationUntil);
            void queryClient.invalidateQueries({ queryKey: ['kiosk', 'context'] });
          }}
        />
      </Suspense>
    );
  const contextNotices = context.notices ?? [];
  const publicTap = context.allowTapCheckout;
  const uploads = context.visitorUploadsEnabled;
  const home = () => {
    publicCheckout.reset();
    setScreen({ kind: 'home' });
  };
  const openCheckOut = (preselected: string | null) => {
    publicCheckout.reset();
    setScreen({ kind: 'check-out', preselected });
  };

  function credentialsDone(mode: 'check-in' | 'check-out', result: Visit) {
    void queryClient.invalidateQueries({ queryKey: presenceKey });
    const at = mode === 'check-in' ? result.checkedInAt : (result.checkedOutAt ?? new Date().toISOString());
    const forEveryone = contextNotices.filter((notice) => notice.mode === 'everyone_today');
    const notices = mode === 'check-in' ? [...(result.notices ?? []), ...forEveryone] : [];
    const next: ResultState = { kind: 'result', mode, displayName: result.displayName, at, notices };
    if (mode === 'check-in' && result.consentRequired && result.consentCategories?.length) {
      // Asked once, before the welcome: the person cannot skip it, but every answer may be "No".
      setScreen({ kind: 'consent', visitId: result.id, categories: result.consentCategories, result: next });
    } else if (mode === 'check-out' && result.surveyOffer) {
      setScreen({ kind: 'survey-offer', offer: result.surveyOffer, result: next });
    } else {
      setScreen(next);
    }
  }

  function registrationDone(displayName: string) {
    void queryClient.invalidateQueries({ queryKey: presenceKey });
    const notices = contextNotices.filter((notice) => notice.mode === 'everyone_today');
    setScreen({ kind: 'result', mode: 'check-in', displayName, at: new Date().toISOString(), notices });
  }

  // The registration is a full-screen flow of its own (header, steps, footer), like the staff area.
  if (screen.kind === 'register')
    return (
      <Suspense fallback={<FullPageLoading label="Loading registration" />}>
        <VisitorRegistration onDone={registrationDone} onCancel={home} />
      </Suspense>
    );

  // The unlocked staff area brings its own header and uses the whole width; the presence list is for visitors.
  if (screen.kind === 'staff')
    return (
      <main className="tablet tablet--staff">
        <StaffArea now={now} onLocked={home} />
      </main>
    );

  // The staff PIN and the price lookup use the whole width; the presence list is for checking in and out.
  const fullWidth = screen.kind === 'staff-pin' || screen.kind === 'price';

  return (
    <main className={fullWidth ? 'tablet tablet--staff' : 'tablet'}>
      <header className="tablet-header">
        <div className="tablet-header__brand">
          <BrandMark kind="logo" className="tablet-header__logo" />
          <div>
            <p className="tablet-header__name">{branding.identity.displayName}</p>
            <p className="tablet-header__device">{context.deviceName}</p>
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
        {screen.kind === 'home' && (
          <HomeScreen
            staffDestination={context.staffDestination}
            notices={contextNotices.filter((notice) => notice.mode === 'banner')}
            onCheckIn={() => setScreen({ kind: 'check-in' })}
            onCheckOut={() => openCheckOut(null)}
            onPrice={() => setScreen({ kind: 'price' })}
            onStaff={context.staffToolsEnabled ? () => setScreen({ kind: 'staff-pin' }) : undefined}
          />
        )}
        {screen.kind === 'person' && (
          <PersonScreenOf
            visitId={screen.visitId}
            presence={presence.data?.items ?? []}
            resetSeconds={context.kioskResetSeconds}
            onCheckOut={publicTap ? (visitId) => openCheckOut(visitId) : undefined}
            onUpload={uploads ? (visitId) => setScreen({ kind: 'upload', visitId }) : undefined}
            onBack={home}
          />
        )}
        {screen.kind === 'upload' && (
          <PersonScreenOf
            visitId={screen.visitId}
            presence={presence.data?.items ?? []}
            resetSeconds={context.kioskResetSeconds}
            upload
            onBack={() => setScreen({ kind: 'person', visitId: screen.visitId })}
            onLeave={home}
          />
        )}
        {screen.kind === 'price' && (
          <Suspense fallback={<FullPageLoading label="Loading price lookup" />}>
            <PriceLookup onBack={home} resetSeconds={context.kioskResetSeconds} />
          </Suspense>
        )}
        {screen.kind === 'staff-pin' && (
          <StaffPinScreen onUnlocked={() => setScreen({ kind: 'staff' })} onBack={home} />
        )}
        {screen.kind === 'check-in' && (
          <CredentialsScreen
            mode="check-in"
            methods={context.checkInMethods}
            onSuccess={(result) => credentialsDone('check-in', result)}
            onRegistration={() => setScreen({ kind: 'register' })}
            onLabRulesNeeded={(credentials, need) => setScreen({ kind: 'lab-rules', credentials, need })}
            onCancel={home}
          />
        )}
        {screen.kind === 'check-out' &&
          (publicTap ? (
            <CheckOutScreen
              key={screen.preselected ?? ''}
              presence={presence.data?.items ?? []}
              preselected={screen.preselected}
              pending={publicCheckout.isPending}
              error={publicCheckout.isError ? publicCheckout.error.message : ''}
              onCheckOut={(visit) => publicCheckout.mutate(visit.visitId)}
              onUseCredentials={
                context.checkOutMethods.length > 0 ? () => setScreen({ kind: 'check-out-credentials' }) : undefined
              }
              onCancel={home}
            />
          ) : (
            <CredentialsScreen
              mode="check-out"
              methods={context.checkOutMethods}
              onSuccess={(result) => credentialsDone('check-out', result)}
              onCancel={home}
            />
          ))}
        {screen.kind === 'check-out-credentials' && (
          <CredentialsScreen
            mode="check-out"
            methods={context.checkOutMethods}
            onSuccess={(result) => credentialsDone('check-out', result)}
            onCancel={home}
          />
        )}
        {screen.kind === 'lab-rules' && (
          <LabRulesScreen
            credentials={screen.credentials}
            need={screen.need}
            onSuccess={(result) =>
              isRegistrationStarted(result) ? setScreen({ kind: 'register' }) : credentialsDone('check-in', result)
            }
            onCancel={home}
          />
        )}
        {screen.kind === 'consent' && (
          <ConsentScreen
            visitId={screen.visitId}
            displayName={screen.result.displayName}
            categories={screen.categories}
            resetSeconds={context.kioskResetSeconds}
            onDone={() => setScreen(screen.result)}
            onIdle={home}
          />
        )}
        {screen.kind === 'survey-offer' && (
          <SurveyOfferScreen
            offer={screen.offer}
            displayName={screen.result.displayName}
            resetSeconds={context.kioskResetSeconds}
            onDeclined={() => setScreen(screen.result)}
            onHome={home}
          />
        )}
        {screen.kind === 'result' && (
          <ResultScreen
            mode={screen.mode}
            displayName={screen.displayName}
            at={screen.at}
            notices={screen.notices}
            onDone={home}
          />
        )}
      </section>

      {!fullWidth && (
        <PresencePanel
          items={presence.data?.items ?? []}
          onSelect={(visit) => setScreen({ kind: 'person', visitId: visit.visitId })}
          canCheckOut={publicTap}
          canUpload={uploads}
        />
      )}
    </main>
  );
}

/**
 * The tapped person, or their upload screen; a visit that ended meanwhile (checked out elsewhere) returns to the start
 * screen.
 */
function PersonScreenOf({
  visitId,
  presence,
  resetSeconds,
  upload = false,
  onCheckOut,
  onUpload,
  onBack,
  onLeave,
}: {
  visitId: string;
  presence: PublicPresence[];
  resetSeconds: number;
  upload?: boolean;
  onCheckOut?: (visitId: string) => void;
  onUpload?: (visitId: string) => void;
  onBack: () => void;
  /** Where a visit that ended goes; the start screen unless given. */
  onLeave?: () => void;
}) {
  const visit = presence.find((item) => item.visitId === visitId);
  const leave = onLeave ?? onBack;
  useEffect(() => {
    if (!visit) leave();
  }, [visit, leave]);
  if (!visit) return null;
  if (upload)
    return (
      <Suspense fallback={<FullPageLoading label="Loading upload" />}>
        <UploadScreen visit={visit} resetSeconds={resetSeconds} onBack={onBack} />
      </Suspense>
    );
  return (
    <PersonScreen
      visit={visit}
      resetSeconds={resetSeconds}
      onCheckOut={onCheckOut ? () => onCheckOut(visit.visitId) : undefined}
      onUpload={onUpload ? () => onUpload(visit.visitId) : undefined}
      onBack={onBack}
    />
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
