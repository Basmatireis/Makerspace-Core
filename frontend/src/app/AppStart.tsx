import { Theme } from '@carbon/react';
import { useBranding } from '../features/branding/branding';
import { BrandMark } from './BrandMark';
import { useLoadingState } from './loadingState';
import { SlowLoadingHint } from './SlowLoadingHint';

/**
 * The frame of the staff application while it checks the session. index.html shows the same frame, and holds its
 * styles, before any script or stylesheet has arrived; this one adds the name of the installation.
 */
export function AppStart({ step }: { step: string }) {
  const branding = useBranding();
  useLoadingState();
  return (
    <div className="start start--app" data-page-loading>
      <Theme theme="g100" className="start__header">
        <BrandMark kind="compact" className="app-header__logo" />
        <span className="app-header__wordmark">
          <span>{branding.identity.legalOrganizationName}</span>
          <strong>{branding.identity.displayName}</strong>
        </span>
      </Theme>
      <div className="start__nav" aria-hidden="true">
        {Array.from({ length: 8 }, (_, index) => (
          <i key={index} />
        ))}
      </div>
      <p className="start__step" role="status">
        <span className="start__ring" />
        {step}
      </p>
      <SlowLoadingHint />
    </div>
  );
}
