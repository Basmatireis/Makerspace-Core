import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  Button,
  InlineNotification,
  Modal,
  Stack,
  StructuredListBody,
  StructuredListWrapper,
  PasswordInput,
  Toggle,
} from '@carbon/react';
import { Password, TrashCan } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { updateManagedDevice } from '../../../api/generated/managed-devices/managed-devices';
import type { ManagedDevice, UpdateManagedDeviceRequest } from '../../../api/generated/models';
import { useSecretMutation } from '../../../api/use-secret-mutation';
import { DestructiveActionDialog } from '../../../app/DestructiveActionDialog';
import { DetailRow, DetailSection } from '../../../app/DetailSection';
import { MutationError } from './ConfirmationModal';
import { keys } from './deviceShared';

const pinPattern = /^[0-9]{6,12}$/;

/** The stored settings of the device with only the staff tools changed; the update replaces every field. */
function updateRequest(
  device: ManagedDevice,
  change: Pick<UpdateManagedDeviceRequest, 'staffToolsEnabled' | 'staffPin'>,
): UpdateManagedDeviceRequest {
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
    ...change,
  };
}

/**
 * Staff tools of a kiosk: a PIN that belongs to the tablet (not to a person) unlocks its staff area. The PIN is
 * write-only; the page only learns whether one is set.
 */
export function DeviceStaffToolsSection({ device, canManage }: { device: ManagedDevice; canManage: boolean }) {
  const queryClient = useQueryClient();
  const [pinOpen, setPinOpen] = useState(false);
  const pinButtonRef = useRef<HTMLButtonElement>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.devices });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) =>
      updateManagedDevice(device.id, updateRequest(device, { staffToolsEnabled: enabled })),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () =>
      updateManagedDevice(device.id, updateRequest(device, { staffToolsEnabled: false, staffPin: null })),
    onSuccess: async () => {
      setRemoveOpen(false);
      await refresh();
    },
  });

  return (
    <DetailSection
      title="Staff tools"
      description="Staff open the staff area of this kiosk with a PIN that belongs to the tablet, not to a person. Changing or removing the PIN locks the staff area at once."
    >
      <Stack gap={5}>
        <StructuredListWrapper isCondensed>
          <StructuredListBody>
            <DetailRow label="Staff PIN" value={device.staffPinSet ? 'Set' : 'Not set'} />
          </StructuredListBody>
        </StructuredListWrapper>
        <Toggle
          id={`staff-tools-${device.id}`}
          labelText="Staff tools on this kiosk"
          labelA="Off"
          labelB="On"
          toggled={device.staffToolsEnabled}
          disabled={!canManage || (!device.staffPinSet && !device.staffToolsEnabled) || toggle.isPending}
          onToggle={(enabled) => toggle.mutate(enabled)}
        />
        {!device.staffPinSet && <p className="settings-section__description">Set a staff PIN first.</p>}
        {toggle.error && (
          <MutationError
            title="Staff tools not changed"
            error={toggle.error}
            conflictMessage="The device changed in another session. Reload and try again."
          />
        )}
        {canManage && (
          <div className="button-cluster">
            <Button ref={pinButtonRef} kind="tertiary" renderIcon={Password} onClick={() => setPinOpen(true)}>
              {device.staffPinSet ? 'Change PIN' : 'Set PIN'}
            </Button>
            {device.staffPinSet && (
              <Button kind="danger--tertiary" renderIcon={TrashCan} onClick={() => setRemoveOpen(true)}>
                Remove PIN
              </Button>
            )}
          </div>
        )}
      </Stack>
      {pinOpen && (
        <StaffPinModal
          device={device}
          launcherButtonRef={pinButtonRef}
          onClose={() => setPinOpen(false)}
          onSaved={refresh}
        />
      )}
      <DestructiveActionDialog
        open={removeOpen}
        title="Remove the staff PIN?"
        fate="none"
        confirmLabel="Remove PIN"
        pending={remove.isPending}
        error={remove.error?.message}
        onClose={() => {
          setRemoveOpen(false);
          remove.reset();
        }}
        onConfirm={() => remove.mutate()}
      >
        <p>Staff tools are switched off and the staff area of this kiosk locks at once.</p>
      </DestructiveActionDialog>
    </DetailSection>
  );
}

function StaffPinModal({
  device,
  launcherButtonRef,
  onClose,
  onSaved,
}: {
  device: ManagedDevice;
  /** The button that opened the dialog; focus returns to it when the dialog goes away. */
  launcherButtonRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  // The dialog is unmounted on close, so it returns focus itself (as DestructiveActionDialog does).
  useEffect(() => {
    const launcher = launcherButtonRef.current;
    return () => {
      if (launcher?.isConnected) launcher.focus();
    };
  }, [launcherButtonRef]);
  const [pin, setPin] = useState('');
  const [repeat, setRepeat] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const save = useSecretMutation((value: string) =>
    updateManagedDevice(device.id, updateRequest(device, { staffPin: value })),
  );
  const pinProblem = pinPattern.test(pin) ? '' : 'Use 6 to 12 digits.';
  const repeatProblem = repeat === pin ? '' : 'The PINs do not match.';

  async function submit() {
    setSubmitted(true);
    if (pinProblem || repeatProblem) return;
    try {
      await save.mutateAsync(pin);
      await onSaved();
      onClose();
    } catch {
      // The error is shown in the dialog.
    }
  }

  return (
    <Modal
      open
      size="sm"
      modalHeading={device.staffPinSet ? 'Change the staff PIN' : 'Set the staff PIN'}
      primaryButtonText={save.isPending ? 'Saving…' : 'Save PIN'}
      primaryButtonDisabled={save.isPending}
      secondaryButtonText="Cancel"
      onRequestSubmit={() => void submit()}
      onRequestClose={onClose}
      launcherButtonRef={launcherButtonRef}
    >
      <Stack gap={5}>
        <p>Staff enter this PIN on the kiosk to open its staff area. Changing it locks the staff area at once.</p>
        <PasswordInput
          id="staff-pin-new"
          labelText="New staff PIN"
          inputMode="numeric"
          autoComplete="new-password"
          value={pin}
          invalid={submitted && Boolean(pinProblem)}
          invalidText={pinProblem}
          helperText="6 to 12 digits"
          onChange={(event) => setPin(event.target.value.trim())}
        />
        <PasswordInput
          id="staff-pin-repeat"
          labelText="Repeat the PIN"
          inputMode="numeric"
          autoComplete="new-password"
          value={repeat}
          invalid={submitted && !pinProblem && Boolean(repeatProblem)}
          invalidText={repeatProblem}
          onChange={(event) => setRepeat(event.target.value.trim())}
        />
        {save.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="PIN not saved"
            subtitle={save.error.message}
          />
        )}
      </Stack>
    </Modal>
  );
}
