/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: a standalone entry point, never hot-reloaded as a module */
// PROTOTYPE: standalone build of the prototype of the Statistics page, without the API or sign-in. The shell copies the look of
// AppShell (header, side navigation, background art); entries outside the prototype only show a notice.
import { StrictMode, useEffect, useRef, useState, type MouseEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { FeatureFlags, Header, HeaderGlobalAction, HeaderGlobalBar, HeaderMenuButton, HeaderName, SideNav, SideNavDivider, SideNavItems, SideNavLink, Theme } from '@carbon/react';
import { Asleep, ChevronDown, Help, Information, Light, Notification } from '@carbon/icons-react';
import { createMemoryRouter, Link, Outlet, RouterProvider, useLocation } from 'react-router-dom';
import '../src/styles/index.scss';
import '../src/app/components/listTables.scss';
import { PermissionId, type CurrentUser, type PublicLegalLinks } from '../src/api/generated/models';
import { AppNavigation } from '../src/app/AppNavigation';
import { PageHeaderSlot } from '../src/app/pageHeaderSlot';
import { ToastProvider, useNotify } from '../src/app/toasts';
import { PersonAvatar } from '../src/features/users/PersonAvatar';
import './stats.scss';
import { StatisticsPage } from './Page';
import { CoreJobs } from './CoreJobs';
import { Concept } from './Concept';
import { StatsStore } from './store';
import logo from '../public/brand/htumkr-symbol.png';
import background from '../public/brand/bg-makerspace.webp';

document.documentElement.style.setProperty('--app-background-image', `url(${background})`);
document.documentElement.style.setProperty('--app-auth-background-image', `url(${background})`);

// The viewer of the artifact sets data-theme, otherwise the system decides.
const dark = window.matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => {
  const chosen = document.documentElement.dataset.theme;
  document.documentElement.classList.toggle('cds--g100', chosen ? chosen === 'dark' : dark.matches);
};
applyTheme();
dark.addEventListener('change', applyTheme);
new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

const NARROW = '(max-width: 65.98rem)';
const narrowNow = () => window.matchMedia(NARROW).matches;

// The navigation is Core's own. It gets somebody who may see everything; only Statistics leads somewhere here.
const somebody = { permissions: Object.values(PermissionId), person: { id: 'sample', firstName: 'Sam', lastName: 'Sample' } } as unknown as CurrentUser;
const legal = { imprint: { mode: 'internal', href: '/legal/imprint' }, privacy: { mode: 'internal', href: '/legal/privacy' } } as unknown as PublicLegalLinks;
function Navigation({ pathname, onNavigate }: { pathname: string; onNavigate: () => void }) {
  const notify = useNotify();
  const elsewhere = (event: MouseEvent) => {
    const link = (event.target as Element).closest('a');
    if (!link || ['/statistics', '/entwurf', '/workshop/jobs'].includes(link.getAttribute('href') ?? '')) return;
    event.preventDefault(); event.stopPropagation(); notify({ kind: 'info', title: `${link.textContent} ist nicht Teil des Entwurfs` });
  };
  return (
    <div className="st-nav" role="presentation" onClickCapture={elsewhere}>
      <SideNavItems>
        <SideNavLink as={Link} to="/entwurf" renderIcon={Information} isActive={pathname === '/entwurf'} aria-current={pathname === '/entwurf' ? 'page' : undefined} onClick={onNavigate}>Was sich ändert</SideNavLink>
        <SideNavDivider />
      </SideNavItems>
      <AppNavigation currentUser={somebody} legal={legal} onNavigate={onNavigate} />
    </div>
  );
}

/** Looks like the account menu of the app; here it only changes the colours. */
function Account() {
  const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null);
  const isDark = document.documentElement.classList.contains('cds--g100');
  useEffect(() => { const outside = (event: Event) => { if (!box.current?.contains(event.target as Node)) setOpen(false); }; document.addEventListener('pointerdown', outside); return () => document.removeEventListener('pointerdown', outside); }, []);
  return (
    <div className="account-menu" ref={box}>
      <button type="button" className="account-menu__button" aria-label="Profile menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="account-menu__picture"><PersonAvatar personId="sample" name="Sam Sample" size="sm" decorative /></span><span className="account-menu__name">Sam Sample</span><ChevronDown aria-hidden="true" className="account-menu__chevron" />
      </button>
      {open && <div className="account-menu__panel"><button type="button" className="account-menu__item" onClick={() => { document.documentElement.dataset.theme = isDark ? 'light' : 'dark'; setOpen(false); }}>{isDark ? <Light size={20} /> : <Asleep size={20} />}{isDark ? 'Light mode' : 'Dark mode'}</button></div>}
    </div>
  );
}
function HeaderActions() {
  const notify = useNotify();
  const say = (what: string) => () => notify({ kind: 'info', title: `${what} ist nicht Teil des Entwurfs` });
  return (
    <HeaderGlobalBar>
      <HeaderGlobalAction aria-label="Help" tooltipAlignment="end" onClick={say('Help')}><Help size={20} /></HeaderGlobalAction>
      <HeaderGlobalAction aria-label="Notifications" tooltipAlignment="end" onClick={say('Notifications')}><Notification size={20} /></HeaderGlobalAction>
      <Account />
    </HeaderGlobalBar>
  );
}

function Shell() {
  const { pathname } = useLocation();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [narrow, setNarrow] = useState(narrowNow);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  const [expanded, setExpanded] = useState(() => !narrowNow());
  useEffect(() => {
    const media = window.matchMedia(NARROW);
    const change = (event: MediaQueryListEvent) => {
      setNarrow(event.matches);
      setExpanded(!event.matches);
    };
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    setExpanded(!narrow);
  }, [narrow, pathname]);
  const navOpen = expanded;
  const pushed = navOpen && !narrow;
  return (
    <StatsStore>
      <ToastProvider>
        <div className="app-shell">
          <Theme theme="g100">
            <Header aria-label="Makerspace">
              <HeaderMenuButton
                aria-label={navOpen ? 'Close navigation' : 'Open navigation'}
                isActive={navOpen}
                isCollapsible
                onClick={() => setExpanded(!navOpen)}
              />
              <HeaderName as={Link} to="/statistics" prefix="" className="app-header__brand">
                <img aria-hidden="true" className="brand-mark app-header__logo" src={logo} alt="" />
                <span className="app-header__wordmark">
                  <span>HTU Graz</span>
                  <strong>Makerspace</strong>
                </span>
              </HeaderName>
              <div ref={setSlot} className="app-header__page" />
              <HeaderActions />
              <SideNav
                aria-label="Primary navigation"
                expanded={navOpen}
                isFixedNav
                isPersistent={false}
                onOverlayClick={() => setExpanded(false)}
              >
                <Navigation pathname={pathname} onNavigate={() => narrow && setExpanded(false)} />
              </SideNav>
            </Header>
          </Theme>
          <main
            id="main-content"
            tabIndex={-1}
            className={`app-main${pushed ? ' app-main--nav-expanded' : ''}`}
          >
            <PageHeaderSlot value={slot}>
              <Outlet />
            </PageHeaderSlot>
          </main>
        </div>
      </ToastProvider>
    </StatsStore>
  );
}

const TABS = ['visitors', 'machines', 'jobs', 'money', 'material', 'explore', 'report'];
const start = location.hash.slice(1);
const router = createMemoryRouter(
  [{ element: <Shell />, children: [{ path: '/entwurf', element: <Concept /> }, { path: '/workshop/jobs', element: <CoreJobs /> }, { path: '*', element: <StatisticsPage /> }] }],
  { initialEntries: [start === 'concept' ? '/entwurf' : `/statistics${TABS.includes(start) ? `?tab=${start}` : ''}`] },
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <FeatureFlags enableV12DynamicFloatingStyles>
      <RouterProvider router={router} />
    </FeatureFlags>
  </StrictMode>,
);
