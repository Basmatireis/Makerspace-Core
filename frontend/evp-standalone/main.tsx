/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: a standalone entry point, never hot-reloaded as a module */
// PROTOTYPE: standalone build of the events prototype, without the API or sign-in. The shell copies the look of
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
  DocumentSecurity,
  Help,
  Information,
  Launch,
  Notification,
  Policy,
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
import '../src/features/events/prototype/prototype.scss';
import { PersonaSwitch } from '../src/features/events/prototype/parts';
import { PrototypeProvider } from '../src/features/events/prototype/store';
import { EventsHomePrototype } from '../src/features/events/prototype/EventsHomePrototype';
import { EventPagePrototype } from '../src/features/events/prototype/EventPagePrototype';
import { PublicEventPrototype } from '../src/features/events/prototype/PublicEventPrototype';
import { ME } from '../src/features/events/prototype/model';
import logo from '../public/brand/htumkr-symbol.png';
import background from '../public/brand/bg-makerspace.webp';

document.documentElement.style.setProperty('--app-background-image', `url(${background})`);
document.documentElement.style.setProperty('--app-auth-background-image', `url(${background})`);

const PUBLIC = [
  { id: 'arduino', label: 'Workshop' },
  { id: 'lnf', label: 'Research night' },
  { id: 'repair', label: 'Repair Café' },
];

const NARROW = '(max-width: 65.98rem)';
const narrowNow = () => window.matchMedia(NARROW).matches;

/** A navigation entry that is not part of the prototype: it only says so. */
function Elsewhere({ label, icon }: { label: string; icon?: typeof Calendar }) {
  const notify = useNotify();
  const say = () => notify({ kind: 'info', title: `${label} is not part of the prototype` });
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
  const internal = pathname.startsWith('/events/prototype');
  return (
    <>
      <SideNavItems className="app-side-nav__primary">
        <Elsewhere label="Dashboard" icon={Dashboard} />
        <Group title="Workshop" icon={Tools} items={['Jobs', 'Machines', 'Inventory']} />
        <Group title="Sales & payments" icon={Receipt} items={['Orders', 'Payments', 'Pricing']} />
        <SideNavMenu title="Operations" renderIcon={Calendar} defaultExpanded isActive={internal}>
          <Elsewhere label="Open Days" />
          <SideNavMenuItem
            as={Link}
            to="/events/prototype"
            isActive={internal}
            aria-current={internal ? 'page' : undefined}
            onClick={onNavigate}
          >
            Events
          </SideNavMenuItem>
          <Elsewhere label="Attendance" />
        </SideNavMenu>
        <Group
          title="Working groups"
          icon={UserMultiple}
          items={['Overview', 'Tickets & to-dos', 'Purchases', 'Projects']}
        />
        <Group title="Signage" icon={Screen} items={['Displays', 'Web embeds', 'Announcements', 'Screens', 'Media']} />
        <Group title="Directory" icon={UserMultiple} items={['People', 'Organizations', 'Staffing', 'Messages']} />
        <SideNavDivider />
        <li className="app-side-nav__heading">Public event pages</li>
        {PUBLIC.map((item) => {
          const to = `/events-prototype/public/${item.id}`;
          return (
            <SideNavLink
              key={item.id}
              as={Link}
              to={to}
              renderIcon={Launch}
              isActive={pathname === to}
              aria-current={pathname === to ? 'page' : undefined}
              onClick={onNavigate}
            >
              {item.label}
            </SideNavLink>
          );
        })}
        <SideNavDivider />
        <li className="app-side-nav__heading">Administration</li>
        <Elsewhere label="Statistics" icon={ChartBar} />
        <Elsewhere label="Settings" icon={Settings} />
        <Elsewhere label="Audit Log" icon={DocumentSecurity} />
      </SideNavItems>
      <SideNavItems className="app-side-nav__secondary">
        <Elsewhere label="Help" icon={Help} />
        <Elsewhere label="About" icon={Information} />
        <Elsewhere label="Imprint" icon={Policy} />
        <Elsewhere label="Privacy policy" icon={DocumentSecurity} />
      </SideNavItems>
    </>
  );
}

function HeaderActions() {
  const notify = useNotify();
  const say = (what: string) => () => notify({ kind: 'info', title: `${what} is not part of the prototype` });
  return (
    <HeaderGlobalBar>
      <div className="evp-header-bar">
        <span>Sample data · View as</span>
        <PersonaSwitch />
      </div>
      <span className="header-account__name">{ME.name}</span>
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
  const isPublic = pathname.startsWith('/events-prototype/public');
  const [narrow, setNarrow] = useState(narrowNow);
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
  // Public pages open without the side navigation, as visitors see them; the menu button still opens it.
  useEffect(() => {
    setExpanded(!narrow && !isPublic);
  }, [narrow, isPublic, pathname]);
  const navOpen = expanded;
  const pushed = navOpen && !narrow && !isPublic;
  return (
    <PrototypeProvider inlineBar={false}>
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
              <HeaderName as={Link} to="/events/prototype" prefix="" className="app-header__brand">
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
                <Navigation pathname={pathname} onNavigate={() => (narrow || isPublic) && setExpanded(false)} />
              </SideNav>
            </Header>
          </Theme>
          <main
            id="main-content"
            tabIndex={-1}
            className={isPublic ? 'evp-standalone-public' : `app-main${pushed ? ' app-main--nav-expanded' : ''}`}
            style={isPublic ? { marginTop: '3rem' } : undefined}
          >
            <Outlet />
          </main>
        </div>
      </ToastProvider>
    </PrototypeProvider>
  );
}

const router = createMemoryRouter(
  [
    {
      element: <Shell />,
      children: [
        { path: '/events/prototype', element: <EventsHomePrototype /> },
        { path: '/events/prototype/:eventId', element: <EventPagePrototype /> },
        { path: '/events-prototype/public/:eventId', element: <PublicEventPrototype /> },
        { path: '*', element: <EventsHomePrototype /> },
      ],
    },
  ],
  { initialEntries: ['/events/prototype'] },
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
