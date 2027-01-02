import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FeatureFlags } from '@carbon/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { setReauthenticationHandler } from './api/http-client';
import { queryClient } from './api/query-client';
import { App } from './app/App';
import { applyApplicationStyles } from './app/applicationStyles';
import { rememberComponentStack } from './app/errorSummary';
import { RouteErrorPage } from './app/RouteErrorPage';
import { SessionEventHandler } from './features/auth/auth';
import { BrandingProvider } from './features/branding/branding';
import './styles/index.scss';
import './app/components/listTables.scss';

// The "Confirm it's you" dialog is only needed when an operation asks for a fresh sign-in, so it loads on demand.
setReauthenticationHandler((request) =>
  import('./features/auth/mfa/promptReauthentication').then(({ promptReauthentication }) =>
    promptReauthentication(request),
  ),
);

const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <>
        <SessionEventHandler />
        <App />
      </>
    ),
    errorElement: <RouteErrorPage />,
  },
]);

const root = createRoot(document.getElementById('root')!, {
  // Keeps the component stack of an error an error boundary caught, so the error page can include it in its details.
  onCaughtError: (error, errorInfo) => {
    console.error(error);
    rememberComponentStack(error, errorInfo.componentStack);
  },
});

void applyApplicationStyles().then(() =>
  root.render(
    <StrictMode>
      {/* Tooltips, toggletips and dropdown menus are positioned as fixed layers, so tables, tiles and modals with
        overflow no longer clip them. */}
      <FeatureFlags enableV12DynamicFloatingStyles>
        <QueryClientProvider client={queryClient}>
          <BrandingProvider>
            {/* As a transition, React would keep the old page and menu entry on screen until the code of the next page
              has arrived, so a click would show nothing on a slow connection. */}
            <RouterProvider router={router} useTransitions={false} />
          </BrandingProvider>
        </QueryClientProvider>
      </FeatureFlags>
    </StrictMode>,
  ),
);
