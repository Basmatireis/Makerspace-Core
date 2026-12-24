/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: a standalone entry point, never hot-reloaded as a module */
// PROTOTYPE: standalone build of the prototype of the Website area, without the API or sign-in. The shell copies the look of
// AppShell (header, side navigation, background art); entries outside the prototype only show a notice.
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Header,
  HeaderGlobalAction,
  HeaderGlobalBar,
  HeaderMenuButton,
  HeaderName,
  SideNav,
  SideNavDivider,
  SideNavItems,
  SideNavLink,
  SideNavMenu,
  SideNavMenuItem,
  Theme,
} from '@carbon/react';
import {
  Calendar,
  ChartBar,
  Dashboard,
  Earth,
  DocumentSecurity,
  Help,
  Information,
  Notification,
  Receipt,
  Screen,
  Settings,
  Tools,
  UserAvatar,
  UserMultiple,
} from '@carbon/icons-react';
import { createMemoryRouter, Link, Outlet, RouterProvider, useLocation } from 'react-router-dom';
import '../src/styles/index.scss';
import { ToastProvider, useNotify } from '../src/app/toasts';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/sofia-sans-extra-condensed/800.css';
import './wsp.scss';
import { AuditPage } from './Audit';
import { DevicePage, DevicesPage } from './Devices';
import { MachinePage, MachinesPage } from './Machines';
import { MaterialPage } from './Material';
import { NewsPage, PostPage } from './News';
import { SettingsPage } from './Settings';
import { Store } from './store';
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

/** A navigation entry that is not part of the prototype: it only says so. */
function Elsewhere({ label, icon }: { label: string; icon?: typeof Calendar }) {
  const notify = useNotify();
  const say = () => notify({ kind: 'info', title: `${label} bleibt, wie es ist` });
  return icon ? (
    <SideNavLink href="#" renderIcon={icon} onClick={(event: React.MouseEvent) => (event.preventDefault(), say())}>
      {label}
    </SideNavLink>
  ) : (
    <SideNavMenuItem href="#" onClick={(event: React.MouseEvent) => (event.preventDefault(), say())}>
      {label}
    </SideNavMenuItem>
  );
}

function Group({ title, icon, items }: { title: string; icon: typeof Calendar; items: string[] }) {
  return (
    <SideNavMenu title={title} renderIcon={icon}>
      {items.map((item) => (
        <Elsewhere key={item} label={item} />
      ))}
    </SideNavMenu>
  );
}

function Navigation({ pathname, onNavigate }: { pathname: string; onNavigate: () => void }) {
  const link = (label: string, to: string) => {
    const active = pathname.startsWith(to);
    return (
      <SideNavMenuItem as={Link} to={to} isActive={active} aria-current={active ? 'page' : undefined} onClick={onNavigate}>
        {label}
      </SideNavMenuItem>
    );
  };
  const single = (label: string, to: string, icon: typeof Calendar) => (
    <SideNavLink as={Link} to={to} renderIcon={icon} isActive={pathname.startsWith(to)} aria-current={pathname.startsWith(to) ? 'page' : undefined} onClick={onNavigate}>
      {label}
    </SideNavLink>
  );
  return (
    <>
      <SideNavItems className="app-side-nav__primary">
        {single('Bestandsaufnahme', '/entwurf', Information)}
        <SideNavDivider />
        <Elsewhere label="Dashboard" icon={Dashboard} />
        <SideNavMenu title="Workshop" renderIcon={Tools} defaultExpanded isActive={pathname.startsWith('/workshop')}>
          <Elsewhere label="Jobs" />
          {link('Machines', '/workshop/machines')}
          <Elsewhere label="Inventory" />
        </SideNavMenu>
        <Group title="Sales & payments" icon={Receipt} items={['Orders', 'Payments', 'Pricing']} />
        <Group title="Operations" icon={Calendar} items={['Open Days', 'Events', 'Attendance']} />
        <Group title="Working groups" icon={UserMultiple} items={['Overview', 'Tickets & to-dos', 'Purchases', 'Projects']} />
        <Group title="Signage" icon={Screen} items={['Displays', 'Web embeds', 'Announcements', 'Screens', 'Media']} />
        <SideNavMenu title="Website" renderIcon={Earth} defaultExpanded isActive={pathname.startsWith('/website')}>
          {link('News', '/website/news')}
          {link('Devices', '/website/devices')}
          {link('Material', '/website/material')}
        </SideNavMenu>
        <Group title="Directory" icon={UserMultiple} items={['People', 'Organizations', 'Staffing', 'Messages']} />
        <SideNavDivider />
        <li className="app-side-nav__heading">Administration</li>
        <Elsewhere label="Statistics" icon={ChartBar} />
        {single('Settings', '/settings/website', Settings)}
        <Elsewhere label="Audit Log" icon={DocumentSecurity} />
      </SideNavItems>
    </>
  );
}

function HeaderActions() {
  const notify = useNotify();
  const say = (what: string) => () => notify({ kind: 'info', title: `${what} bleibt, wie es ist` });
  return (
    <HeaderGlobalBar>
      <span className="wx-sample">Entwurf mit Beispieldaten</span>
      <span className="header-account__name">Noel</span>
      <HeaderGlobalAction aria-label="Help" tooltipAlignment="end" onClick={say('Help')}>
        <Help size={20} />
      </HeaderGlobalAction>
      <HeaderGlobalAction aria-label="Notifications" tooltipAlignment="end" onClick={say('Notifications')}>
        <Notification size={20} />
      </HeaderGlobalAction>
      <HeaderGlobalAction aria-label="Profile menu" tooltipAlignment="end" onClick={say('The profile menu')}>
        <UserAvatar size={20} />
      </HeaderGlobalAction>
    </HeaderGlobalBar>
  );
}

function Shell() {
  const { pathname } = useLocation();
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
    <Store>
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
              <HeaderName as={Link} to="/entwurf" prefix="" className="app-header__brand">
                <img aria-hidden="true" className="brand-mark app-header__logo" src={logo} alt="" />
                <span className="app-header__wordmark">
                  <span>HTU Graz</span>
                  <strong>Makerspace</strong>
                </span>
              </HeaderName>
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
            <Outlet />
          </main>
        </div>
      </ToastProvider>
    </Store>
  );
}

const START: Record<string, string> = { news: '/website/news', devices: '/website/devices', material: '/website/material', setup: '/settings/website' };
const router = createMemoryRouter(
  [
    {
      element: <Shell />,
      children: [
        { path: '/entwurf', element: <AuditPage /> },
        { path: '/website/news', element: <NewsPage /> },
        { path: '/website/news/:id', element: <PostPage /> },
        { path: '/website/devices', element: <DevicesPage /> },
        { path: '/website/devices/:id', element: <DevicePage /> },
        { path: '/website/material', element: <MaterialPage /> },
        { path: '/settings/website', element: <SettingsPage /> },
        { path: '/workshop/machines', element: <MachinesPage /> },
        { path: '/workshop/machines/:name', element: <MachinePage /> },
        { path: '*', element: <AuditPage /> },
      ],
    },
  ],
  { initialEntries: [START[location.hash.slice(1)] ?? '/entwurf'] },
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
