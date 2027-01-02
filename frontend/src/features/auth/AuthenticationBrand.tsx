import { BrandMark } from '../../app/BrandMark';
import { useBranding } from '../branding/branding';

export function AuthenticationBrand() {
  const branding = useBranding();
  return (
    <div className="auth-card__brand">
      <BrandMark kind="logo" className="auth-card__logo" />
      <p className="auth-card__eyebrow">{branding.identity.applicationName}</p>
    </div>
  );
}
