import { Stack, Toggle } from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { updateManagedDevice } from '../../../api/generated/managed-devices/managed-devices';
import type { ManagedDevice, UpdateManagedDeviceRequest } from '../../../api/generated/models';
import { DetailSection } from '../../../app/DetailSection';
import { MutationError } from './ConfirmationModal';
import { keys } from './deviceShared';

/** The stored settings of the device with only the staff tools changed; the update replaces every field. */
function updateRequest(device: ManagedDevice, staffToolsEnabled: boolean): UpdateManagedDeviceRequest {
  return {
    name: device.name,
    deviceTypeId: device.deviceTypeId,
    expiresAt: device.expiresAt,
    expectedVersion: device.version,
    sessionPolicyId: device.sessionPolicyId,
    terminalEnabled: device.terminalEnabled,
    allowedApplicationModes: device.allowedApplicationModes,
    checkInMethods: device.checkInMethods,
    checkOutMethods: device.checkOutMethods,
    allowTapCheckout: device.allowTapCheckout,
    offerSurveysAtCheckout: device.offerSurveysAtCheckout,
    kioskResetSeconds: device.kioskResetSeconds,
    capabilities: device.capabilities,
    staffToolsEnabled,
  };
}

/**
 * Staff tools of a kiosk: staff open its staff area with the staff PIN they set in their own profile. The PIN shows
 * that someone may open the staff area, not who they are.
 */
export function DeviceStaffToolsSection({ device, canManage }: { device: ManagedDevice; canManage: boolean }) {
  const queryClient = useQueryClient();
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => updateManagedDevice(device.id, updateRequest(device, enabled)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.devices }),
  });

  return (
    <DetailSection
      title="Staff tools"
      description="Staff open the staff area of this kiosk with their personal staff PIN, which they set under Profile › Kiosk staff PIN. Switching staff tools off locks the staff area at once."
    >
      <Stack gap={5}>
        <Toggle
          id={`staff-tools-${device.id}`}
          labelText="Staff tools on this kiosk"
          labelA="Off"
          labelB="On"
          toggled={device.staffToolsEnabled}
          disabled={!canManage || toggle.isPending}
          onToggle={(enabled) => toggle.mutate(enabled)}
        />
        {toggle.error && (
          <MutationError
            title="Staff tools not changed"
            error={toggle.error}
            conflictMessage="The device changed in another session. Reload and try again."
          />
        )}
      </Stack>
    </DetailSection>
  );
}
