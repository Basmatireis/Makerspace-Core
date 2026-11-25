import { Button, InlineNotification, RadioTile, Stack, TileGroup } from '@carbon/react';
import { ArrowLeft, Locked, Login } from '@carbon/icons-react';
import { useState } from 'react';
import { PinKeypad } from '../../features/kiosk/components/PinKeypad';
import { initials } from '../../features/kiosk/components/format';
import { useIdleCountdown } from '../../features/kiosk/components/useIdleCountdown';
import { staffPin } from './mockData';
import { useProto } from './protoState';
import type { Nav } from './screens';

const maxTries = 5;

export function StaffPin({ nav }: { nav: Nav }) {
  const { pinFailures, wrongPin } = useProto();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  useIdleCountdown(nav.home);
  const locked = pinFailures >= maxTries;

  function submit() {
    if (pin === staffPin) {
      nav.go({ kind: 'staff-who' });
      return;
    }
    const left = maxTries - pinFailures - 1;
    wrongPin();
    setPin('');
    setError(left > 0 ? `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.` : '');
  }

  return (
    <div className="tablet-identify">
      <div className="tablet-identify__header">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={nav.home}>
          Back
        </Button>
      </div>
      <h1 className="tablet-identify__title">Staff access</h1>
      {locked ? (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Locked for 5 minutes"
          subtitle="Too many wrong PINs. Ask a supervisor, or sign in to the app on your own device."
        />
      ) : (
        <div className="tablet-pin">
          <Stack gap={5}>
            <div>
              <p className="cds--label" id="staff-pin-label">
                Staff PIN
              </p>
              <div className="tablet-pin__display" aria-labelledby="staff-pin-label">
                <span className="tablet-pin__mask" aria-hidden="true">
                  {pin.length > 0 ? '•'.repeat(pin.length) : <span>Enter this tablet&apos;s staff PIN</span>}
                </span>
                <span className="tablet-pin__count" aria-hidden="true">
                  {pin.length} {pin.length === 1 ? 'digit' : 'digits'}
                </span>
              </div>
              <p className="cds--form__helper-text">Enter this tablet&apos;s staff PIN</p>
            </div>
            {error && <p className="proto-error">{error}</p>}
            <Button className="tablet-submit" size="2xl" renderIcon={Login} disabled={pin.length < 4} onClick={submit}>
              Unlock
            </Button>
          </Stack>
          <PinKeypad
            label="Staff PIN keypad"
            onDigit={(digit) => {
              setError('');
              setPin((current) => (current.length < 12 ? current + digit : current));
            }}
            onBackspace={() => setPin((current) => current.slice(0, -1))}
            onClear={() => setPin('')}
          />
        </div>
      )}
    </div>
  );
}

export function StaffWho({ nav, onPick }: { nav: Nav; onPick: (personId: string) => void }) {
  const { people } = useProto();
  const [selected, setSelected] = useState<string | null>(null);
  useIdleCountdown(nav.home);
  const supervisors = people.filter((person) => person.role === 'Supervisor');

  return (
    <div className="tablet-identify">
      <div className="tablet-identify__header">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={nav.home}>
          Back
        </Button>
      </div>
      <h1 className="tablet-identify__title">Who are you?</h1>
      {supervisors.length === 0 ? (
        <p className="tablet-home__lead">No supervisor is checked in.</p>
      ) : (
        <TileGroup
          className="tablet-checkout"
          legend="Tap your name"
          name="staff-who"
          valueSelected={selected ?? undefined}
          onChange={(value) => setSelected(String(value))}
        >
          {supervisors.map((person) => (
            <RadioTile key={person.id} id={`staff-who-${person.id}`} value={person.id}>
              <span className="tablet-person__row">
                <span className="tablet-person__avatar" aria-hidden="true">
                  {initials(person.name)}
                </span>
                <span className="tablet-person__name">{person.name}</span>
                <span className="tablet-person__since">since {person.since}</span>
              </span>
            </RadioTile>
          ))}
        </TileGroup>
      )}
      <p className="cds--form__helper-text">Actions are recorded as you, via Entrance tablet.</p>
      <Button
        className="tablet-submit"
        size="2xl"
        renderIcon={Locked}
        disabled={!selected}
        onClick={() => {
          if (!selected) return;
          onPick(selected);
          nav.go({ kind: 'staff-menu' });
        }}
      >
        Continue
      </Button>
      <Button kind="ghost" size="lg" onClick={() => nav.go({ kind: 'staff-signin' })}>
        Just sign in to the app
      </Button>
    </div>
  );
}
