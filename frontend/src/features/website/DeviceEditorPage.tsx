import './styles.scss';
import { useState } from 'react';
import {
  Button,
  FilterableMultiSelect,
  IconButton,
  NumberInput,
  Select,
  SelectItem,
  Stack,
  TextInput,
  Toggle,
} from '@carbon/react';
import { Add, ArrowDown, ArrowUp, TrashCan } from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useFieldArray, useForm, type Control, useWatch } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router-dom';
import type { WebsiteDevice, WebsiteDeviceList, WebsiteMachineChoice } from '../../api/generated/models';
import { createWebsiteDevice, deleteWebsiteDevice, updateWebsiteDevice } from '../../api/generated/website/website';
import { PageShell } from '../../app/PageShell';
import { ErrorState, InlineLoadingState } from '../../app/PageState';
import { useNotify } from '../../app/toasts';
import { UnsavedChangesDialog } from '../../app/UnsavedChangesDialog';
import { useUnsavedChanges } from '../../app/useUnsavedChanges';
import { emptyText, textDraft, textRequest, useWebsiteRights, type TextDraft } from './model';
import { DeleteDialog, ImagePicker, Panel, PublishRightNote, QueryBoundary, SaveError, TextPair } from './parts';
import { websitePaths } from './paths';
import { devicesQuery, materialQuery, websiteKeys } from './queries';

const MAX_ENTRIES = 12;

type Values = {
  name: string;
  slug: string;
  category: TextDraft;
  kind: TextDraft;
  summary: TextDraft;
  specs: { label: TextDraft; value: TextDraft }[];
  // Field arrays need objects, so a plain text sits in one.
  ideas: { text: TextDraft }[];
  steps: { text: TextDraft }[];
  imageId: string | null;
  sceneImageId: string | null;
  materialGroupId: string;
  machineIds: string[];
  published: boolean;
  showLive: boolean;
  onStartPage: boolean;
  position: number;
};

const valuesOf = (device: WebsiteDevice | undefined, position: number): Values => ({
  name: device?.name ?? '',
  slug: device?.slug ?? '',
  category: textDraft(device?.category),
  kind: textDraft(device?.kind),
  summary: textDraft(device?.summary),
  specs: (device?.specs ?? []).map((spec) => ({ label: textDraft(spec.label), value: textDraft(spec.value) })),
  ideas: (device?.ideas ?? []).map((text) => ({ text: textDraft(text) })),
  steps: (device?.steps ?? []).map((text) => ({ text: textDraft(text) })),
  imageId: device?.imageId ?? null,
  sceneImageId: device?.sceneImageId ?? null,
  materialGroupId: device?.materialGroupId ?? '',
  machineIds: device?.machineIds ?? [],
  published: device?.published ?? false,
  showLive: device?.showLive ?? false,
  onStartPage: device?.onStartPage ?? false,
  position: device?.position ?? position,
});

const requestOf = (values: Values) => ({
  name: values.name.trim(),
  category: textRequest(values.category),
  kind: textRequest(values.kind),
  summary: textRequest(values.summary),
  specs: values.specs.map((spec) => ({ label: textRequest(spec.label), value: textRequest(spec.value) })),
  ideas: values.ideas.map((entry) => textRequest(entry.text)),
  steps: values.steps.map((entry) => textRequest(entry.text)),
  imageId: values.imageId,
  sceneImageId: values.sceneImageId,
  materialGroupId: values.materialGroupId || null,
  machineIds: values.machineIds,
  published: values.published,
  showLive: values.showLive,
  onStartPage: values.onStartPage,
  position: values.position,
  ...(values.slug.trim() ? { slug: values.slug.trim() } : {}),
});

/** `/website/devices/new` and `/website/devices/:deviceId`. */
export function DeviceEditorPage() {
  const { deviceId } = useParams();
  // The form starts from fresh data, not from what an earlier visit left in the cache.
  const devices = useQuery({ ...devicesQuery(), refetchOnMount: 'always' });
  const [round, setRound] = useState(0);
  const device = devices.data?.items.find((item) => item.id === deviceId);
  if (devices.data && devices.isFetchedAfterMount && (deviceId === undefined || device))
    return (
      <DeviceEditor
        key={`${deviceId ?? 'new'}-${round}`}
        loaded={device}
        list={devices.data}
        onReload={() => void devices.refetch().then(() => setRound((current) => current + 1))}
      />
    );
  return (
    <PageShell title="Device" breadcrumbs={[{ label: 'Website' }, { label: 'Devices', to: websitePaths.devices }]}>
      <QueryBoundary query={devices} label="device">
        {devices.isFetchedAfterMount ? (
          <ErrorState title="Device not found" message="Somebody may have deleted it." />
        ) : (
          <InlineLoadingState label="Loading device" />
        )}
      </QueryBoundary>
    </PageShell>
  );
}

function DeviceEditor({
  loaded,
  list,
  onReload,
}: {
  loaded?: WebsiteDevice;
  list: WebsiteDeviceList;
  onReload: () => void;
}) {
  const navigate = useNavigate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const { canManage, canPublish } = useWebsiteRights();
  // The version these edits started from; a refetch in the background must not replace it.
  const [device, setDevice] = useState(loaded);
  const [deleting, setDeleting] = useState(false);
  const material = useQuery(materialQuery());
  const [nextPosition] = useState(() => Math.max(0, ...list.items.map((item) => item.position + 1)));
  const form = useForm<Values>({ defaultValues: valuesOf(device, nextPosition) });
  const { isDirty, errors } = form.formState;
  const guard = useUnsavedChanges({ isDirty });
  const readOnly = device?.published ? !canPublish : !canManage;
  const showLive = useWatch({ control: form.control, name: 'showLive' });
  // A machine belongs to one description, so those of other devices are not offered.
  const taken = new Set(list.items.filter((item) => item.id !== device?.id).flatMap((item) => item.machineIds));
  const machines = list.machines.filter((machine) => !taken.has(machine.id));

  const save = useMutation({
    mutationFn: (values: Values) =>
      device
        ? updateWebsiteDevice(device.id, { expectedVersion: device.version, ...requestOf(values) })
        : createWebsiteDevice(requestOf(values)),
    onSuccess: async (saved) => {
      setDevice(saved);
      form.reset(valuesOf(saved, nextPosition));
      await queryClient.invalidateQueries({ queryKey: websiteKeys.devices() });
      notify({ kind: 'success', title: device ? 'Device saved' : 'Device created' });
      if (!device) guard.bypassAfterSubmit(() => void navigate(websitePaths.device(saved.id), { replace: true }));
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteWebsiteDevice(device?.id ?? '', { expectedVersion: device?.version ?? 0 }),
    onSuccess: () => {
      form.reset(form.getValues());
      void queryClient.invalidateQueries({ queryKey: websiteKeys.devices() });
      guard.bypassAfterSubmit(() => void navigate(websitePaths.devices));
    },
  });

  return (
    <PageShell
      title={device?.name ?? 'New device'}
      width="wide"
      breadcrumbs={[{ label: 'Website' }, { label: 'Devices', to: websitePaths.devices }]}
      actions={
        readOnly ? undefined : (
          <div className="ws-editor__bar">
            {device && (
              <Button kind="danger--ghost" onClick={() => setDeleting(true)}>
                Delete
              </Button>
            )}
            <Button
              disabled={save.isPending || (Boolean(device) && !isDirty)}
              onClick={() => void form.handleSubmit((values) => save.mutate(values))()}
            >
              {save.isPending ? 'Saving…' : device ? 'Save' : 'Create device'}
            </Button>
          </div>
        )
      }
    >
      <div className="ws-stack">
        {device && readOnly && canManage && <PublishRightNote />}
        <SaveError error={save.error} onReload={onReload} />
        <div className="ws-editor">
          <Panel>
            <TextInput
              id="device-name"
              labelText="Name"
              placeholder="e.g. Bambu Lab P1S"
              maxLength={150}
              readOnly={readOnly}
              invalid={Boolean(errors.name)}
              invalidText="Enter a name"
              {...form.register('name', { validate: (value) => value.trim() !== '' })}
            />
            <TextPair
              control={form.control}
              name="category"
              id="device-category"
              label="Area"
              maxLength={100}
              required
              readOnly={readOnly}
              helperText="For example 3D-Druck. Devices with the same area stand together."
            />
            <TextPair
              control={form.control}
              name="kind"
              id="device-kind"
              label="Kind of device"
              maxLength={100}
              required
              readOnly={readOnly}
            />
            <TextPair
              control={form.control}
              name="summary"
              id="device-summary"
              label="Description"
              maxLength={1000}
              rows={5}
              required
              readOnly={readOnly}
            />
            <SpecFields control={form.control} readOnly={readOnly} />
            <TextListFields
              control={form.control}
              name="ideas"
              title="What you can make"
              entry="Idea"
              maxLength={100}
              readOnly={readOnly}
            />
            <TextListFields
              control={form.control}
              name="steps"
              title="How it works"
              entry="Step"
              maxLength={500}
              rows={2}
              readOnly={readOnly}
            />
          </Panel>
          <Stack gap={6}>
            <Panel>
              <Stack gap={5}>
                <h2 className="ws-section-title">Publication</h2>
                <Controller
                  control={form.control}
                  name="published"
                  render={({ field }) => (
                    <Toggle
                      id="device-published"
                      labelText="On the website"
                      labelA="Draft"
                      labelB="Published"
                      toggled={field.value}
                      disabled={!canPublish}
                      onToggle={field.onChange}
                    />
                  )}
                />
                {!canPublish && (
                  <p className="ws-secondary">Publishing needs the permission to publish on the website.</p>
                )}
                <Controller
                  control={form.control}
                  name="machineIds"
                  render={({ field }) => (
                    <FilterableMultiSelect<WebsiteMachineChoice>
                      id="device-machines"
                      titleText="Machines"
                      helperText="The machines this description stands for"
                      placeholder="Choose machines"
                      items={machines}
                      itemToString={(machine) => machine?.name ?? ''}
                      initialSelectedItems={machines.filter((machine) => field.value.includes(machine.id))}
                      disabled={readOnly}
                      onChange={({ selectedItems }) => field.onChange(selectedItems.map((machine) => machine.id))}
                    />
                  )}
                />
                <Controller
                  control={form.control}
                  name="showLive"
                  render={({ field }) => (
                    <Toggle
                      id="device-live"
                      labelText="Show whether the machines are free or out of order, when they are back, and their progress"
                      labelA="No"
                      labelB="Yes"
                      toggled={field.value}
                      disabled={readOnly}
                      onToggle={field.onChange}
                    />
                  )}
                />
                <Controller
                  control={form.control}
                  name="onStartPage"
                  render={({ field }) => (
                    <Toggle
                      id="device-start-page"
                      labelText="Also list the machines on the home page, under what is running"
                      labelA="No"
                      labelB="Yes"
                      toggled={showLive && field.value}
                      disabled={readOnly || !showLive}
                      onToggle={field.onChange}
                    />
                  )}
                />
                <p className="ws-secondary">
                  The website never gets the name of a job or person. Runs hidden from signage stay hidden here too.
                </p>
              </Stack>
            </Panel>
            <Panel>
              <Stack gap={5}>
                <h2 className="ws-section-title">Images</h2>
                <Controller
                  control={form.control}
                  name="imageId"
                  render={({ field }) => (
                    <ImagePicker
                      id="device-image"
                      label="Device"
                      helperText="Best with a transparent background"
                      value={field.value}
                      readOnly={readOnly}
                      onChange={field.onChange}
                    />
                  )}
                />
                <Controller
                  control={form.control}
                  name="sceneImageId"
                  render={({ field }) => (
                    <ImagePicker
                      id="device-scene"
                      label="Device at work"
                      value={field.value}
                      readOnly={readOnly}
                      onChange={field.onChange}
                    />
                  )}
                />
              </Stack>
            </Panel>
            <Panel>
              <Stack gap={5}>
                <h2 className="ws-section-title">Page</h2>
                <Select
                  id="device-material"
                  labelText="Material"
                  helperText="The material group its page links to"
                  disabled={readOnly || !material.data}
                  {...form.register('materialGroupId')}
                  // The options arrive after the form, so the value is set again once they are there.
                  key={material.data ? 'ready' : 'loading'}
                >
                  <SelectItem value="" text="None" />
                  {(material.data?.groups ?? []).map((group) => (
                    <SelectItem key={group.id} value={group.id} text={group.name.de} />
                  ))}
                </Select>
                <Controller
                  control={form.control}
                  name="position"
                  rules={{ validate: (value) => Number.isInteger(value) && value >= 0 && value <= 100000 }}
                  render={({ field, fieldState }) => (
                    <NumberInput
                      id="device-position"
                      label="Position"
                      helperText="Lower numbers come first"
                      min={0}
                      max={100000}
                      readOnly={readOnly}
                      value={field.value}
                      invalid={fieldState.invalid}
                      invalidText="Enter a whole number from 0"
                      onChange={(_, { value }) => field.onChange(value === '' ? NaN : Number(value))}
                    />
                  )}
                />
                <TextInput
                  id="device-slug"
                  labelText="Address"
                  helperText={device ? 'Changing it breaks links to the old one.' : 'Empty makes it from the name.'}
                  maxLength={100}
                  readOnly={readOnly}
                  invalid={Boolean(errors.slug)}
                  invalidText="Use lowercase letters, digits and single hyphens"
                  {...form.register('slug', {
                    validate: (value) => value.trim() === '' || /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value.trim()),
                  })}
                />
              </Stack>
            </Panel>
          </Stack>
        </div>
      </div>
      {deleting && device && (
        <DeleteDialog
          title="Delete device"
          mutation={remove}
          onClose={() => {
            remove.reset();
            setDeleting(false);
          }}
        >
          <p>The description of “{device.name}” is deleted. The machines in the app stay as they are.</p>
        </DeleteDialog>
      )}
      <UnsavedChangesDialog guard={guard} />
    </PageShell>
  );
}

function EntryActions({
  entry,
  index,
  count,
  onMove,
  onRemove,
}: {
  entry: string;
  index: number;
  count: number;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
}) {
  return (
    <div className="ws-list-entry__actions" role="group" aria-label={`${entry} ${index + 1}`}>
      <IconButton
        label="Move up"
        kind="ghost"
        size="sm"
        disabled={index === 0}
        onClick={() => onMove(index, index - 1)}
      >
        <ArrowUp />
      </IconButton>
      <IconButton
        label="Move down"
        kind="ghost"
        size="sm"
        disabled={index === count - 1}
        onClick={() => onMove(index, index + 1)}
      >
        <ArrowDown />
      </IconButton>
      <IconButton label="Remove" kind="ghost" size="sm" onClick={() => onRemove(index)}>
        <TrashCan />
      </IconButton>
    </div>
  );
}

function SpecFields({ control, readOnly }: { control: Control<Values>; readOnly: boolean }) {
  const { fields, append, remove, move } = useFieldArray({ control, name: 'specs' });
  return (
    <section>
      <h2 className="ws-section-title">Technical data</h2>
      {fields.map((field, index) => (
        <div key={field.id} className="ws-list-entry">
          <div className="ws-list-entry__fields">
            <TextPair
              control={control}
              name={`specs.${index}.label`}
              id={`spec-label-${field.id}`}
              label="Property"
              maxLength={100}
              required
              readOnly={readOnly}
            />
            <TextPair
              control={control}
              name={`specs.${index}.value`}
              id={`spec-value-${field.id}`}
              label="Value"
              maxLength={150}
              required
              readOnly={readOnly}
            />
          </div>
          {!readOnly && (
            <EntryActions entry="Property" index={index} count={fields.length} onMove={move} onRemove={remove} />
          )}
        </div>
      ))}
      {!readOnly && fields.length < MAX_ENTRIES && (
        <Button
          kind="tertiary"
          size="sm"
          renderIcon={Add}
          onClick={() => append({ label: emptyText(), value: emptyText() })}
        >
          Add property
        </Button>
      )}
    </section>
  );
}

function TextListFields({
  control,
  name,
  title,
  entry,
  maxLength,
  rows,
  readOnly,
}: {
  control: Control<Values>;
  name: 'ideas' | 'steps';
  title: string;
  entry: string;
  maxLength: number;
  rows?: number;
  readOnly: boolean;
}) {
  const { fields, append, remove, move } = useFieldArray({ control, name });
  return (
    <section>
      <h2 className="ws-section-title">{title}</h2>
      {fields.map((field, index) => (
        <div key={field.id} className="ws-list-entry">
          <TextPair
            control={control}
            name={`${name}.${index}.text`}
            id={`${name}-${field.id}`}
            label={`${entry} ${index + 1}`}
            maxLength={maxLength}
            rows={rows}
            required
            readOnly={readOnly}
          />
          {!readOnly && (
            <EntryActions entry={entry} index={index} count={fields.length} onMove={move} onRemove={remove} />
          )}
        </div>
      ))}
      {!readOnly && fields.length < MAX_ENTRIES && (
        <Button kind="tertiary" size="sm" renderIcon={Add} onClick={() => append({ text: emptyText() })}>
          Add {entry.toLowerCase()}
        </Button>
      )}
    </section>
  );
}
