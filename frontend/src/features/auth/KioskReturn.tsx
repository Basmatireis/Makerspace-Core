import { Button } from '@carbon/react';
import { ArrowLeft } from '@carbon/icons-react';
import { Link, useNavigate } from 'react-router-dom';
import { useIdleCountdown } from '../kiosk/components/useIdleCountdown';

/** As long as the kiosk's other screens wait: the sign-in page there holds a half-typed address or password. */
const idleSeconds = 60;
const warnSeconds = 15;

/**
 * The way back on the sign-in page opened from the entrance kiosk. Nobody walks away from a shared tablet with the
 * sign-in page open for long: without a touch it returns to the kiosk by itself, which drops what was typed.
 */
export function KioskReturn() {
  const navigate = useNavigate();
  const left = useIdleCountdown(() => void navigate('/kiosk', { replace: true }), idleSeconds);
  return (
    <div>
      <Button as={Link} to="/kiosk" kind="ghost" size="md" renderIcon={ArrowLeft}>
        Back to kiosk
      </Button>
      {left <= warnSeconds && <p className="cds--form__helper-text">No activity — back to the kiosk in {left} s.</p>}
    </div>
  );
}
