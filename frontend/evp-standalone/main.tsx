// PROTOTYPE: standalone build of the events prototype, without the API, sign-in or the real app shell.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Header, HeaderName, HeaderNavigation, HeaderMenuItem, Theme } from '@carbon/react';
import { createMemoryRouter, Link, Outlet, RouterProvider, useLocation } from 'react-router-dom';
import '../src/styles/index.scss';
import { ToastProvider } from '../src/app/toasts';
import '../src/features/events/prototype/prototype.scss';
import { PersonaSwitch } from '../src/features/events/prototype/parts';
import { PrototypeProvider } from '../src/features/events/prototype/store';
import { EventsHomePrototype } from '../src/features/events/prototype/EventsHomePrototype';
import { EventPagePrototype } from '../src/features/events/prototype/EventPagePrototype';
import { PublicEventPrototype } from '../src/features/events/prototype/PublicEventPrototype';

const PUBLIC = [
  { id: 'arduino', label: 'Public: Workshop' },
  { id: 'lnf', label: 'Public: Research night' },
  { id: 'repair', label: 'Public: Repair Café' },
];

function Shell() {
  const { pathname } = useLocation();
  const isPublic = pathname.startsWith('/events-prototype/public');
  return (
    <PrototypeProvider inlineBar={false}>
      <ToastProvider>
        <Theme theme="g100">
          <Header aria-label="Makerspace">
            <HeaderName as={Link} to="/events/prototype" prefix="Makerspace">
              Events prototype
            </HeaderName>
            <HeaderNavigation aria-label="Prototype pages">
              <HeaderMenuItem as={Link} to="/events/prototype" isActive={!isPublic}>
                Internal
              </HeaderMenuItem>
              {PUBLIC.map((item) => (
                <HeaderMenuItem
                  key={item.id}
                  as={Link}
                  to={`/events-prototype/public/${item.id}`}
                  isActive={pathname === `/events-prototype/public/${item.id}`}
                >
                  {item.label}
                </HeaderMenuItem>
              ))}
            </HeaderNavigation>
            <div className="evp-header-bar">
              <span>Sample data · View as</span>
              <PersonaSwitch />
            </div>
          </Header>
        </Theme>
        <main
          className={isPublic ? 'evp-standalone-public' : 'app-main'}
          style={isPublic ? { marginTop: '3rem' } : undefined}
        >
          <Outlet />
        </main>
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
