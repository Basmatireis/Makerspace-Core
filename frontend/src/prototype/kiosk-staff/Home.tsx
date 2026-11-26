import { Button, ClickableTile } from '@carbon/react';
import { Calculator, ChevronRight, Login, Logout, UserAdmin } from '@carbon/icons-react';
import { useBranding } from '../../features/branding/branding';
import { useProto } from './protoState';
import type { Nav } from './screens';

// Start screen hierarchy: Check in / Check out as two large primary blocks, the price lookup as a full-width tile
// right below them, and Staff as a small icon button in the corner.
export function Home({ nav }: { nav: Nav }) {
  const branding = useBranding();
  const { tapCheckOut } = useProto();
  return (
    <div className="proto-home">
      <Button
        className="proto-home__staff"
        kind="ghost"
        size="md"
        hasIconOnly
        renderIcon={UserAdmin}
        iconDescription="Staff"
        tooltipPosition="left"
        onClick={() => nav.go({ kind: 'staff-pin' })}
      />

      <div className="proto-home__content">
        <div>
          <h1 className="tablet-home__title">Welcome to the {branding.identity.displayName}</h1>
          <p className="tablet-home__lead">Check in when you arrive and check out before you leave.</p>
        </div>

        <div className="proto-home__actions">
          <Button className="tablet-action proto-home__primary" size="2xl" renderIcon={Login} onClick={() => undefined}>
            Check in
          </Button>
          <Button
            className="tablet-action proto-home__primary"
            kind="secondary"
            size="2xl"
            renderIcon={Logout}
            onClick={() => undefined}
            title={tapCheckOut ? undefined : 'Prototype: opens the credentials screen'}
          >
            Check out
          </Button>
        </div>

        <ClickableTile className="proto-home__price" onClick={() => nav.go({ kind: 'price' })}>
          <Calculator size={32} aria-hidden="true" />
          <span className="proto-home__price-text">
            <span className="proto-home__price-title">What does it cost?</span>
            <span className="proto-home__price-sub">Price lookup for machine time and materials</span>
          </span>
          <ChevronRight size={24} aria-hidden="true" />
        </ClickableTile>
      </div>
    </div>
  );
}
