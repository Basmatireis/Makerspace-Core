import { useState } from 'react';
import { Button } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OwnDevice } from '../../api/generated/models';
import { removeOwnDevice } from '../../api/generated/authentication/authentication';
import { ActionRow, ActionRows } from '../../app/components/ActionRows';
import { StackCard } from '../../app/components/CardList';
import { formatDateTime } from '../../app/dateTime';
import { useNotify } from '../../app/toasts';
import { ownDevicesQuery } from '../push/queries';

const shownAtFirst = 5;

function stateText(device: OwnDevice): string {
  return [
    device.current ? 'This device' : `Last used ${formatDateTime(device.lastUsedAt)}`,
    device.signedIn ? '' : 'Signed out',
    device.remembered ? 'Stays signed in' : '',
    device.push ? 'Push on' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Where the person is signed in, so that a lost phone can be signed out from anywhere else. */
export function OwnDevicesCard() {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const devices = useQuery(ownDevicesQuery());
  const [all, setAll] = useState(false);
  const remove = useMutation({
    mutationFn: (device: OwnDevice) => removeOwnDevice(device.id),
    onSuccess: (_result, device) => notify({ kind: 'success', title: `${device.name ?? 'Device'} signed out` }),
    onError: () =>
      notify({
        kind: 'error',
        title: 'The device was not signed out',
        subtitle: 'Check the connection and try again.',
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ownDevicesQuery().queryKey }),
  });
  const items = [...(devices.data?.items ?? [])].sort((a, b) => Number(b.current) - Number(a.current));
  return (
    <StackCard title="Signed-in devices" count={devices.data ? items.length : undefined}>
      {devices.isError && <p className="person-quiet">Your devices could not be loaded.</p>}
      <ActionRows label="Signed-in devices">
        {(all ? items : items.slice(0, shownAtFirst)).map((device) => {
          const name = device.name ?? 'Unknown device';
          return (
            <ActionRow key={device.id} title={name} text={stateText(device)}>
              {!device.current && (
                <Button
                  kind="ghost"
                  size="md"
                  aria-label={`${device.signedIn ? 'Sign out' : 'Remove'} ${name}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(device)}
                >
                  {device.signedIn ? 'Sign out' : 'Remove'}
                </Button>
              )}
            </ActionRow>
          );
        })}
      </ActionRows>
      {!all && items.length > shownAtFirst && (
        <div>
          <Button kind="ghost" size="md" onClick={() => setAll(true)}>
            Show all {items.length}
          </Button>
        </div>
      )}
    </StackCard>
  );
}
