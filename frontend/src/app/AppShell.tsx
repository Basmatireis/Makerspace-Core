import { lazy, useCallback, Suspense, useEffect, useRef, useState } from 'react';
import {
  Button,
  Header,
  HeaderGlobalAction,
  HeaderGlobalBar,
  HeaderMenuButton,
  HeaderName,
  InlineNotification,
  SideNav,
  SkipToContent,
  Theme,
} from '@carbon/react';
import { Help } from '@carbon/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { authQueryKey, useCurrentUser } from '../features/auth/auth';
import { DemoBanner } from '../features/demo/DemoBanner';
import { PushDeviceSync } from '../features/push/PushDeviceSync';
import { GuideProvider } from '../features/guides/GuideProvider';
import { NotificationAction, NotificationPanel } from '../features/notifications/NotificationBell';
import { NotificationAlertHost } from '../features/notifications/NotificationAlertHost';
import { AccountMenu } from './AccountMenu';
import { BrandMark } from './BrandMark';
import { AppNavigation } from './AppNavigation';
import { PageHeaderSlot } from './pageHeaderSlot';
import { PagePlaceholder } from './PagePlaceholder';
import { FullPageLoading } from './PageState';
import { SlowLoadingHint } from './SlowLoadingHint';
import { ToastProvider } from './toasts';
import { useBranding } from '../features/branding/branding';

// The confirmation form pulls in the PDF viewer, so it loads only for people who have to confirm.
const LabRulesConfirmModal = lazy(() => import('../features/laborordnung/confirm/LabRulesConfirmModal'));
// The first-sign-in tour offer asks the server about progress, so it loads (and fetches) after the shell is up.
const GuideOffer = lazy(() => import('../features/guides/GuideOffer'));
// The notification consent question replaces the application until it is answered, so it loads only for those people.
const ConsentGate = lazy(() => import('../features/mynotifications/ConsentGate'));
// The calendar subscription dialog loads when a `?calendar=subscription` link asks for it.
const CalendarSubscriptionDialog = lazy(() => import('../features/profile/CalendarSubscriptionDialog'));

const NARROW_SHELL_QUERY = '(max-width: 65.98rem)';
/** Pages that use the whole width below the header, without page padding. */
const FULL_WIDTH_PATHS = /^\/(signage\/scenes\/[^/]+|settings\/pdf-templates)\/?$/;

function currentNarrowState(): boolean {
  return typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_SHELL_QUERY).matches : false;
}

export function AppShell() {
  const currentUser = useCurrentUser();
  const branding = useBranding();
  const queryClient = useQueryClient();
  // The dialog is loaded only when needed; afterwards /auth/me reports the raised assurance and the full permissions.
  const confirmSecondFactor = async () => {
    const { promptReauthentication } = await import('../features/auth/mfa/promptReauthentication');
    if (await promptReauthentication({ requiredAssurance: 'strong_mfa' })) {
      await queryClient.invalidateQueries({ queryKey: authQueryKey });
    }
  };
  const location = useLocation();
  const navigate = useNavigate();
  const [isNarrow, setIsNarrow] = useState(currentNarrowState);
  // Full-width work pages (the signage screen editor, the PDF template editor) keep the header but open the navigation only on request.
  const fullWidth = FULL_WIDTH_PATHS.test(location.pathname);
  const [sideNavExpanded, setSideNavExpanded] = useState(() => !currentNarrowState() && !fullWidth);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notificationPanelOpen, setNotificationPanelOpen] = useState(false);
  // Any page can ask for the dialog with `?calendar=subscription`, for example the profile and the Open Days page.
  const calendarLinked = new URLSearchParams(location.search).get('calendar') === 'subscription';
  const closeCalendarDialog = () => {
    const search = new URLSearchParams(location.search);
    search.delete('calendar');
    const rest = search.toString();
    void navigate(
      { pathname: location.pathname, search: rest ? `?${rest}` : '', hash: location.hash },
      { replace: true },
    );
  };
  // The open page puts its title, sections and actions here (see PageHeader).
  const [pageHeaderSlot, setPageHeaderSlot] = useState<HTMLElement | null>(null);
  const notificationActionRef = useRef<HTMLButtonElement>(null);
  const closeProfileMenu = useCallback(() => setProfileMenuOpen(false), []);
  // "Later" (warning mode) hides the modal for this page load only; nothing is stored.
  const [labRulesDeferred, setLabRulesDeferred] = useState(false);
  const labRules = currentUser.laborordnungStatus;
  const showLabRulesModal =
    labRules.actionRequired && labRules.currentVersion !== null && (labRules.mode === 'blocking' || !labRulesDeferred);

  // Right after sign-in the consent question takes the place of the application: no navigation, no dialogs.
  const consentRequired = currentUser.notificationConsentRequired === true;

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia(NARROW_SHELL_QUERY);
    const handleChange = (event: MediaQueryListEvent) => {
      setIsNarrow(event.matches);
      setSideNavExpanded(!event.matches && !FULL_WIDTH_PATHS.test(window.location.pathname));
    };
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    setProfileMenuOpen(false);
    setNotificationPanelOpen(false);
    if (isNarrow) {
      setSideNavExpanded(false);
    }
  }, [isNarrow, location.pathname]);

  useEffect(() => {
    if (!currentNarrowState()) setSideNavExpanded(!fullWidth);
  }, [fullWidth]);

  // Only one menu is open at a time: the navigation, where it lies over the page, and the header panels exclude each other.
  const navOverlays = isNarrow || fullWidth;
  const toggleSideNav = () => {
    if (!sideNavExpanded) {
      setProfileMenuOpen(false);
      setNotificationPanelOpen(false);
    }
    setSideNavExpanded(!sideNavExpanded);
  };
  const toggleNotificationPanel = () => {
    if (!notificationPanelOpen && navOverlays) setSideNavExpanded(false);
    setProfileMenuOpen(false);
    setNotificationPanelOpen(!notificationPanelOpen);
  };
  const toggleProfileMenu = () => {
    if (!profileMenuOpen && navOverlays) setSideNavExpanded(false);
    setNotificationPanelOpen(false);
    setProfileMenuOpen(!profileMenuOpen);
  };

  const handleNavigation = () => {
    if (!isNarrow && !fullWidth) return;
    setSideNavExpanded(false);
    window.requestAnimationFrame(() => {
      document.getElementById('main-content')?.focus();
    });
  };

  return (
    <ToastProvider>
      <PushDeviceSync />
      <GuideProvider>
        <div className="app-shell">
          <Theme theme="g100">
            <Header aria-label={branding.identity.applicationName}>
              <SkipToContent
                onClick={(event) => {
                  event.preventDefault();
                  document.getElementById('main-content')?.focus();
                }}
              />
              {!consentRequired && (
                <HeaderMenuButton
                  aria-label={sideNavExpanded ? 'Close navigation' : 'Open navigation'}
                  isActive={sideNavExpanded}
                  isCollapsible
                  onClick={toggleSideNav}
                />
              )}
              <HeaderName as={Link} to="/dashboard" prefix="" className="app-header__brand">
                <BrandMark kind="compact" className="app-header__logo" />
                <span className="app-header__wordmark">
                  <span>{branding.identity.legalOrganizationName}</span>
                  <strong>{branding.identity.displayName}</strong>
                </span>
              </HeaderName>
              <div ref={setPageHeaderSlot} className="app-header__page" />
              <HeaderGlobalBar>
                {!consentRequired && (
                  <>
                    <HeaderGlobalAction
                      aria-label="Help"
                      tooltipAlignment="end"
                      data-guide="header-help"
                      onClick={() => void navigate('/help')}
                    >
                      <Help size={20} />
                    </HeaderGlobalAction>
                    <NotificationAction
                      expanded={notificationPanelOpen}
                      actionRef={notificationActionRef}
                      onToggle={toggleNotificationPanel}
                    />
                  </>
                )}
                <AccountMenu
                  open={profileMenuOpen}
                  onToggle={toggleProfileMenu}
                  onClose={closeProfileMenu}
                  links={!consentRequired}
                />
              </HeaderGlobalBar>
              <NotificationPanel
                expanded={notificationPanelOpen}
                actionRef={notificationActionRef}
                onClose={() => setNotificationPanelOpen(false)}
              />
              {!consentRequired && (
                <SideNav
                  aria-label="Primary navigation"
                  data-guide="shell-nav"
                  expanded={sideNavExpanded}
                  isFixedNav
                  isPersistent={false}
                  onOverlayClick={() => setSideNavExpanded(false)}
                >
                  <AppNavigation currentUser={currentUser} legal={branding.legal} onNavigate={handleNavigation} />
                </SideNav>
              )}
            </Header>
          </Theme>

          <main
            id="main-content"
            tabIndex={-1}
            className={`app-main${sideNavExpanded && !isNarrow && !fullWidth && !consentRequired ? ' app-main--nav-expanded' : ''}${fullWidth ? ' app-main--full-width' : ''}`}
          >
            <DemoBanner />
            <NotificationAlertHost />
            {currentUser.roomAccessWithdrawn && (
              <InlineNotification
                className="app-notice"
                kind="info"
                lowContrast
                hideCloseButton
                title="You have no room access at the moment"
                subtitle="Until it is recorded again you can read in the app and sign up for open days and events, but not change anything else."
              />
            )}
            {currentUser.authentication.mfaRequired &&
              currentUser.authentication.mfaEnrolled &&
              currentUser.authentication.assurance !== 'strong_mfa' && (
                <section className="lab-rules-warning" aria-label="Second factor confirmation">
                  <InlineNotification
                    kind="info"
                    lowContrast
                    hideCloseButton
                    title="Some of your permissions need a second factor"
                    subtitle="This session was signed in without one, so those permissions are unavailable until you confirm it's you."
                  />
                  <div className="button-cluster">
                    <Button kind="primary" size="sm" onClick={() => void confirmSecondFactor()}>
                      Confirm with second factor
                    </Button>
                  </div>
                </section>
              )}
            <PageHeaderSlot value={pageHeaderSlot}>
              <Suspense fallback={consentRequired ? <FullPageLoading /> : <PagePlaceholder />}>
                {consentRequired ? <ConsentGate /> : <Outlet />}
              </Suspense>
            </PageHeaderSlot>
            <SlowLoadingHint />
          </main>
          {consentRequired ? null : showLabRulesModal ? (
            <Suspense fallback={null}>
              <LabRulesConfirmModal status={labRules} onLater={() => setLabRulesDeferred(true)} />
            </Suspense>
          ) : (
            <Suspense fallback={null}>
              <GuideOffer />
            </Suspense>
          )}
          {calendarLinked && (
            <Suspense fallback={null}>
              <CalendarSubscriptionDialog onClose={closeCalendarDialog} />
            </Suspense>
          )}
        </div>
      </GuideProvider>
    </ToastProvider>
  );
}
