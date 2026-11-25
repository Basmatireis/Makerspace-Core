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
