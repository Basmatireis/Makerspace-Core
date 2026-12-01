import { Button, ClickableTile } from '@carbon/react';
import { Calculator, ChevronRight, Login, Logout, UserAdmin } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import { useBranding } from '../../branding/branding';
import type { KioskNotice } from '../../../api/generated/models';
import { KioskHardwareStatus } from '../DeviceBridgePanel';
import { KioskNotices } from './KioskNotices';

export function HomeScreen({
  staffDestination,
  notices = [],
  onCheckIn,
  onCheckOut,
  onPrice,
  onStaff,
}: {
  staffDestination: string;
  /** Banners a notification rule put on this tablet. */
  notices?: KioskNotice[];
  onCheckIn: () => void;
  onCheckOut: () => void;
  /** Opens the price lookup. */
  onPrice: () => void;
  /** Opens the staff PIN screen; without it Staff leads to the staff sign-in. */
  onStaff?: () => void;
}) {
  const branding = useBranding();
  return (
    <div className="tablet-home">
      <div>
        <h1 className="tablet-home__title">Welcome to the {branding.identity.displayName}</h1>
        {branding.identity.tagline && <p className="tablet-home__tagline">{branding.identity.tagline}</p>}
        <p className="tablet-home__lead">Check in when you arrive and check out before you leave.</p>
      </div>

      <KioskNotices notices={notices} />

      <div className="tablet-home__actions">
        <Button className="tablet-action" size="2xl" renderIcon={Login} onClick={onCheckIn}>
          Check in
        </Button>
        <Button className="tablet-action" kind="secondary" size="2xl" renderIcon={Logout} onClick={onCheckOut}>
          Check out
        </Button>
      </div>

      <ClickableTile className="tablet-home__price" onClick={onPrice}>
        <Calculator size={32} aria-hidden="true" />
        <span className="tablet-home__price-text">
          <span className="tablet-home__price-title">What does it cost?</span>
          <span className="tablet-home__price-sub">Price lookup for machine time and materials</span>
        </span>
        <ChevronRight size={24} aria-hidden="true" />
      </ClickableTile>

      <KioskHardwareStatus />

      {onStaff ? (
        <Button className="tablet-home__staff" kind="ghost" size="lg" renderIcon={UserAdmin} onClick={onStaff}>
          Staff
        </Button>
      ) : (
        <Button
          as={Link}
          to={`/${staffDestination}`}
          state={{ origin: 'kiosk' }}
          className="tablet-home__staff"
          kind="ghost"
          size="lg"
          renderIcon={UserAdmin}
        >
          Staff
        </Button>
      )}
    </div>
  );
}
