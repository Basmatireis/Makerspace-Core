import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FeatureFlags } from '@carbon/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import './prototype.scss';
import '../../features/kiosk/kiosk.scss';
import { App } from './App';

// UI prototype of the kiosk staff tools, price lookup and visitor file upload: mocked data, no API calls. The real
// BrandingProvider is left out, so branding falls back to the defaults.
// The real camera calibration screen saves and cancels through the API; the prototype has none, so those two calls
// are answered here as if the server accepted them.
const realFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.includes('/api/v1/terminal/camera-calibration')) return Promise.resolve(new Response(null, { status: 204 }));
  return realFetch(input, init);
};

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const start = new URLSearchParams(location.search).get('start') ?? '/kiosk';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <FeatureFlags enableV12DynamicFloatingStyles enableV12TileRadioIcons>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[start]}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>
    </FeatureFlags>
  </StrictMode>,
);
