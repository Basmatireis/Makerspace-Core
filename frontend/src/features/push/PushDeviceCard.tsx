import { useState } from 'react';
import { Button, Checkbox, InlineNotification, ListItem, OrderedList } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rememberOwnSession } from '../../api/generated/authentication/authentication';
import type { CurrentUser } from '../../api/generated/models';
import { apiErrorCode } from '../../api/http-client';
import { StackCard } from '../../app/components/CardList';
import { useNotify } from '../../app/toasts';
import { authQueryKey } from '../auth/auth';
import { forDays } from '../auth/staySignedIn';
import { useBranding } from '../branding/branding';
import { disablePushDevice, enablePushDevice, PushBlockedError, pushSupport } from './pushDevice';
import { ownDevicesQuery, pushDeviceQuery } from './queries';

/** Turns push notifications on or off in the browser the person is using, or says what is needed first. */
export function PushDeviceCard() {
  const support = pushSupport();
  return (
    <StackCard title="Push on this device">
      {support === 'supported' ? (
        <PushSwitch />
      ) : support === 'needs-home-screen' ? (
        <HomeScreenSteps />
      ) : (
        <p className="person-quiet">
          This browser cannot show push notifications. Try Chrome, Edge, Firefox or Safari on your phone or computer.
        </p>
      )}
    </StackCard>
  );
}

/** On an iPhone or iPad only an app on the Home Screen may show push notifications. */
function HomeScreenSteps() {
  const branding = useBranding();
  return (
    <>
      <p className="person-quiet">
        On an iPhone or iPad, first add {branding.identity.applicationName} to your Home Screen:
      </p>
      <OrderedList className="push-steps">
        <ListItem>Open the Share menu of the browser.</ListItem>
        <ListItem>Choose “Add to Home Screen”.</ListItem>
        <ListItem>Open the app from there, sign in and come back to this page.</ListItem>
      </OrderedList>
    </>
  );
}

function PushSwitch() {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const device = useQuery(pushDeviceQuery());
  const devices = useQuery(ownDevicesQuery());
  const { staySignedInDays } = useBranding();
  const [staySignedIn, setStaySignedIn] = useState(true);
  const [blocked, setBlocked] = useState(() => Notification.permission === 'denied');
  const current = devices.data?.items.find((item) => item.current);
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: pushDeviceQuery().queryKey }),
      queryClient.invalidateQueries({ queryKey: ownDevicesQuery().queryKey }),
    ]);

  const enable = useMutation({
    mutationFn: async () => {
      await enablePushDevice();
      if (!staySignedInDays || !staySignedIn || !current || current.remembered) return true;
      const session = await rememberOwnSession().catch(() => undefined);
      if (session)
        queryClient.setQueryData<CurrentUser>(authQueryKey, (value) => (value ? { ...value, session } : value));
      return Boolean(session);
    },
    onSuccess: (staysSignedIn) =>
      notify({
        kind: staysSignedIn ? 'success' : 'warning',
        title: 'Push notifications are on',
        subtitle: staysSignedIn ? undefined : 'You do not stay signed in on this device.',
      }),
    onError: (error) => {
      if (error instanceof PushBlockedError) {
        setBlocked(Notification.permission === 'denied');
        return;
      }
      notify({
        kind: 'error',
        title: 'Push notifications were not turned on',
        subtitle:
          apiErrorCode(error) === 'push_unavailable'
            ? 'They are not set up on this installation.'
            : 'Check the connection and try again.',
      });
    },
    onSettled: refresh,
  });
  const disable = useMutation({
    mutationFn: disablePushDevice,
    onSuccess: () => notify({ kind: 'success', title: 'Push notifications are off on this device' }),
    onError: () =>
      notify({ kind: 'error', title: 'The change was not saved', subtitle: 'Check the connection and try again.' }),
    onSettled: refresh,
  });

  if (device.data?.enabled)
    return (
      <>
        <p className="person-quiet">On. Everything ticked under Push appears here, even while the app is closed.</p>
        <div>
          <Button kind="tertiary" size="md" disabled={disable.isPending} onClick={() => disable.mutate()}>
            Turn off
          </Button>
        </div>
      </>
    );
  if (blocked)
    return (
      <InlineNotification
        kind="warning"
        lowContrast
        hideCloseButton
        title="Blocked by the browser"
        subtitle="Allow notifications for this page in the settings of your browser or phone, then reload."
      />
    );
  return (
    <>
      <p className="person-quiet">Shows everything ticked under Push here, even while the app is closed.</p>
      {staySignedInDays && current && !current.remembered && (
        <Checkbox
          id="push-stay-signed-in"
          labelText={`Also stay signed in ${forDays(staySignedInDays)}`}
          checked={staySignedIn}
          onChange={(_event, { checked }) => setStaySignedIn(checked)}
        />
      )}
      <div>
        <Button
          kind="tertiary"
          size="md"
          disabled={device.isPending || enable.isPending}
          onClick={() => enable.mutate()}
        >
          {enable.isPending ? 'Turning on…' : 'Turn on'}
        </Button>
      </div>
    </>
  );
}
