import { Button, Form, NumberInput, Stack, TextInput, Toggle } from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { updateManagedDevice } from '../../../api/generated/managed-devices/managed-devices';
import type { ManagedDevice, VisitorUploadSettings } from '../../../api/generated/models';
import { DetailSection } from '../../../app/DetailSection';
import { MutationError } from './ConfirmationModal';
import { keys } from './deviceShared';

const megabyte = 1_000_000;
const extensionPattern = /^[a-z0-9]{1,10}$/;

type Values = { enabled: boolean; maxFileMegabytes: number; maxFilesPerVisit: number; extensions: string };

function valuesOf(settings: VisitorUploadSettings): Values {
  return {
    enabled: settings.enabled,
    maxFileMegabytes: Math.round(settings.maxFileBytes / megabyte),
    maxFilesPerVisit: settings.maxFilesPerVisit,
    extensions: settings.allowedExtensions.join(', '),
  };
}

/** The typed list as stored: lower case, without dots, each once. */
function parseExtensions(text: string) {
  const items = text
    .split(/[\s,;]+/)
    .map((item) => item.trim().replace(/^\./, '').toLowerCase())
    .filter(Boolean);
  return [...new Set(items)];
}

/**
 * Visitor uploads of a kiosk: whether a tap on a name offers Upload files with a QR code for the person's phone, and
 * the limits each file is checked against. The update replaces every setting of the device, so the request repeats
 * the stored ones.
 */
export function DeviceVisitorUploadsSection({ device, canManage }: { device: ManagedDevice; canManage: boolean }) {
  const queryClient = useQueryClient();
  const form = useForm<Values>({ values: valuesOf(device.visitorUploads) });
  const save = useMutation({
    mutationFn: (values: Values) =>
      updateManagedDevice(device.id, {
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
        visitorUploads: {
          enabled: values.enabled,
          maxFileBytes: Math.round(values.maxFileMegabytes * megabyte),
          maxFilesPerVisit: values.maxFilesPerVisit,
          allowedExtensions: parseExtensions(values.extensions),
        },
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.devices }),
  });
  const disabled = !canManage || save.isPending;

  return (
    <DetailSection
      title="Visitor uploads"
      description="A person who taps their name on this kiosk can send files from their phone to their visit with a QR code. Supervisors download them while the person is here; they are deleted at check-out."
    >
      <Form onSubmit={(event) => void form.handleSubmit((values) => save.mutate(values))(event)}>
        <Stack gap={5}>
          <Controller
            control={form.control}
            name="enabled"
            render={({ field }) => (
              <Toggle
                id={`visitor-uploads-${device.id}`}
                labelText="Visitor uploads on this kiosk"
                labelA="Off"
                labelB="On"
                toggled={field.value}
                disabled={disabled}
                onToggle={(value) => field.onChange(value)}
              />
            )}
          />
          <Controller
            control={form.control}
            name="maxFileMegabytes"
            rules={{ min: 1, max: 500, required: true }}
            render={({ field, fieldState }) => (
              <NumberInput
                id={`visitor-uploads-size-${device.id}`}
                label="Largest file in MB"
                helperText="1 to 500 MB"
                min={1}
                max={500}
                value={field.value}
                disabled={disabled}
                invalid={Boolean(fieldState.error)}
                invalidText="Use 1 to 500 MB."
                onChange={(_event, state) => field.onChange(Number(state.value))}
              />
            )}
          />
          <Controller
            control={form.control}
            name="maxFilesPerVisit"
            rules={{ min: 1, max: 50, required: true }}
            render={({ field, fieldState }) => (
              <NumberInput
                id={`visitor-uploads-count-${device.id}`}
                label="Files per visit"
                helperText="1 to 50"
                min={1}
                max={50}
                value={field.value}
                disabled={disabled}
                invalid={Boolean(fieldState.error)}
                invalidText="Use 1 to 50 files."
                onChange={(_event, state) => field.onChange(Number(state.value))}
              />
            )}
          />
          <TextInput
            id={`visitor-uploads-extensions-${device.id}`}
            labelText="Accepted file types"
            helperText="Extensions separated by commas, for example stl, 3mf, pdf"
            disabled={disabled}
            invalid={Boolean(form.formState.errors.extensions)}
            invalidText="List 1 to 50 extensions of letters and digits."
            {...form.register('extensions', {
              validate: (text) => {
                const items = parseExtensions(text);
                return items.length > 0 && items.length <= 50 && items.every((item) => extensionPattern.test(item));
              },
            })}
          />
          {save.error && (
            <MutationError
              title="Visitor uploads not saved"
              error={save.error}
              conflictMessage="The device changed in another session. Reload and try again."
            />
          )}
          {canManage && (
            <div className="button-cluster">
              <Button type="submit" kind="primary" disabled={disabled || !form.formState.isDirty}>
                {save.isPending ? 'Saving…' : 'Save visitor uploads'}
              </Button>
            </div>
          )}
        </Stack>
      </Form>
    </DetailSection>
  );
}
