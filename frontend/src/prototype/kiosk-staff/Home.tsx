import { Button } from '@carbon/react';
import { Calculator, Login, Logout, UserAdmin } from '@carbon/icons-react';
import { useBranding } from '../../features/branding/branding';
import { useProto } from './protoState';
import type { Nav } from './screens';

// The real HomeScreen plus a price lookup button bottom-right; "Staff sign in" is now "Staff".
export function Home({ nav }: { nav: Nav }) {
  const branding = useBranding();
  const { tapCheckOut } = useProto();
  return (
    <div className="proto-home">
      <div className="tablet-home">
        <div>
          <h1 className="tablet-home__title">Welcome to the {branding.identity.displayName}</h1>
          <p className="tablet-home__lead">Check in when you arrive and check out before you leave.</p>
        </div>

        <div className="tablet-home__actions">
          <Button className="tablet-action" size="2xl" renderIcon={Login} onClick={() => undefined}>
            Check in
          </Button>
          <Button
            className="tablet-action"
            kind="secondary"
            size="2xl"
            renderIcon={Logout}
            onClick={() => undefined}
            title={tapCheckOut ? undefined : 'Prototype: opens the credentials screen'}
          >
            Check out
          </Button>
        </div>

        <div className="tablet-home__footer">
          <Button kind="ghost" size="lg" renderIcon={UserAdmin} onClick={() => nav.go({ kind: 'staff-pin' })}>
            Staff
          </Button>
        </div>
      </div>
      <Button
        className="proto-home__price"
        kind="tertiary"
        size="lg"
        renderIcon={Calculator}
        onClick={() => nav.go({ kind: 'price' })}
      >
        Price lookup
      </Button>
    </div>
  );
}
