import { Button, InlineNotification, Stack } from '@carbon/react';
import { ArrowLeft, Login } from '@carbon/icons-react';
import { useState } from 'react';
import { unlockTerminalStaff } from '../../../api/generated/attendance/attendance';
import { apiErrorCode } from '../../../api/http-client';
import { useSecretMutation } from '../../../api/use-secret-mutation';
import { PinKeypad } from './PinKeypad';
import { IdleNotice } from './IdleNotice';
import { useIdleCountdown } from './useIdleCountdown';

const minDigits = 6;
const maxDigits = 12;

/** The personal staff PIN (set in each person's profile), which opens the staff area. It identifies nobody. */
export function StaffPinScreen({ onUnlocked, onBack }: { onUnlocked: () => void; onBack: () => void }) {
  const [pin, setPin] = useState('');
  const unlock = useSecretMutation((value: string) => unlockTerminalStaff({ pin: value }), {
    onSuccess: onUnlocked,
  });
  const idleLeft = useIdleCountdown(onBack);
  const code = unlock.isError ? apiErrorCode(unlock.error) : undefined;

  function submit() {
    const value = pin;
    setPin('');
    unlock.mutateAsync(value).catch(() => undefined);
  }

  function edit(next: (current: string) => string) {
    if (unlock.isError) unlock.reset();
    setPin(next);
  }

  return (
    <div className="tablet-identify">
      <div className="tablet-identify__header">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={onBack}>
          Back
        </Button>
      </div>
      <h1 className="tablet-identify__title">Staff access</h1>
      {code === 'login_rate_limited' ? (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Too many wrong PINs"
          subtitle="The staff area is locked for a while. Try again later, or sign in to the app on your own device."
        />
      ) : code === 'kiosk_staff_disabled' ? (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Staff tools are off"
          subtitle="Staff tools are not enabled on this tablet."
        />
      ) : (
        <div className="tablet-pin">
          <Stack gap={5}>
            <div>
              <p className="cds--label" id="staff-pin-label">
                Staff PIN
              </p>
              {/* The dots are hidden from assistive technology; the count announces each digit instead. */}
              <div className="tablet-pin__display" role="group" aria-labelledby="staff-pin-label">
                <span className="tablet-pin__mask" aria-hidden="true">
                  {pin.length > 0 ? '•'.repeat(pin.length) : <span>Enter your staff PIN</span>}
                </span>
                <span className="tablet-pin__count" role="status">
                  {pin.length} {pin.length === 1 ? 'digit' : 'digits'} entered
                </span>
              </div>
            </div>
            {unlock.isError && (
              <InlineNotification
                kind="error"
                lowContrast
                hideCloseButton
                title={code === 'kiosk_staff_pin_invalid' ? 'Wrong PIN' : 'Could not unlock'}
                subtitle={code === 'kiosk_staff_pin_invalid' ? 'Try again.' : unlock.error.message}
              />
            )}
            <Button
              className="tablet-submit"
              size="2xl"
              renderIcon={Login}
              disabled={pin.length < minDigits || unlock.isPending}
              onClick={submit}
            >
              Unlock
            </Button>
          </Stack>
          <PinKeypad
            label="Staff PIN keypad"
            onDigit={(digit) => edit((current) => (current.length < maxDigits ? current + digit : current))}
            onBackspace={() => edit((current) => current.slice(0, -1))}
            onClear={() => edit(() => '')}
          />
        </div>
      )}
      <IdleNotice left={idleLeft} />
    </div>
  );
}
