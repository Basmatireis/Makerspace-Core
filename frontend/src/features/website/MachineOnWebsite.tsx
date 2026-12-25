import { InlineNotification, Select, SelectItem } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { setWebsiteMachine } from '../../api/generated/website/website';
import { StackCard } from '../../app/components/CardList';
import { useNotify } from '../../app/toasts';
import { hasPermission, PermissionId } from '../auth/permissions';
import { useCurrentUser } from '../auth/auth';
import { errorMessage, useWebsiteRights } from './model';
import { machinesQuery, websiteKeys } from './queries';

/** The one thing the website needs from a machine: which of its devices shows the state. Saved with the choice. */
export function MachineOnWebsite({ machineId }: { machineId: string }) {
  const mayRead = hasPermission(useCurrentUser(), PermissionId.websiteread);
  const { canPublish } = useWebsiteRights();
  const client = useQueryClient();
  const notify = useNotify();
  const query = useQuery({ ...machinesQuery(), enabled: mayRead });
  const save = useMutation({
    mutationFn: (device: string) => setWebsiteMachine(machineId, { device: device || null }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: websiteKeys.machines() });
      notify({ kind: 'success', title: 'Saved' });
    },
  });
  // Until a website has told which devices it has, there is nothing to choose.
  if (!query.data?.devices.length) return null;
  const { devices, machines } = query.data;
  const chosen = machines.find((machine) => machine.id === machineId)?.device ?? '';
  const device = save.isPending ? save.variables : chosen;
  const same = machines.filter((machine) => chosen && machine.device === chosen);
  const free = same.filter((machine) => machine.status === 'available').length;
  return (
    <StackCard title="Website">
      <Select
        id="machine-website-device"
        labelText="Shows its state at"
        helperText={chosen ? `Visitors see ${free} of ${same.length} free there.` : undefined}
        value={device}
        disabled={!canPublish || save.isPending}
        onChange={(event) => save.mutate(event.target.value)}
      >
        <SelectItem value="" text="Not on the website" />
        {devices.map((item) => (
          <SelectItem key={item.slug} value={item.slug} text={item.name.en ?? item.name.de} />
        ))}
      </Select>
      {save.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Not saved"
          subtitle={errorMessage(save.error)}
        />
      )}
    </StackCard>
  );
}
