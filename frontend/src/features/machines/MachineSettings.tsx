import { useState, type ReactNode } from 'react';
import { Button, Select, SelectItem, TextInput, Toggle } from '@carbon/react';
import { TrashCan } from '@carbon/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import type { ItemIcon, Machine, PrinterProfile, UpdateMachineRequest } from '../../api/generated/models';
import { setMachineWorkingGroup, updateMachine } from '../../api/generated/machines/machines';
import { updatePrinterConnectorAssignment } from '../../api/generated/printer-connectors/printer-connectors';
import { configurePrinterProfile } from '../../api/generated/printing/printing';
import { StackCard } from '../../app/components/CardList';
import { DateInput } from '../../app/DateInput';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { useNotify } from '../../app/toasts';
import type { StepKey } from '../machinelogbook/components/wizard/wizardTypes';
import { connectorKeys, usePrinterConnection } from '../machinelogbook/connectorQueries';
import { DeleteMachineModal } from '../machinelogbook/dialogs/DeleteMachineModal';
import { MachineSetupWizard } from '../machinelogbook/dialogs/MachineSetupWizard';
import { isBambuAdapter, missingUnits, modelById, profileUnitRefs } from '../machinelogbook/printerSetup';
import { processesQuery } from '../machinelogbook/queries';
import { connectorDiagnostic } from '../machinelogbook/shared/connectorHelpers';
import { formatRelative } from '../machinelogbook/shared/format';
import { useCan } from '../machinelogbook/shared/useCan';
import { MachineOnWebsite } from '../website/MachineOnWebsite';
import { workingGroupsOptions } from '../workinggroups/queries';
import { plural } from '../workinggroups/taskModel';
import { IconField } from './IconField';
import { artOf, machineErrorText, type MachineItem } from './machineModel';
import { useDetection, useMachineMutation, useMachineRights } from './queries';

/** The body of an update that leaves everything as it is; an omitted field would be cleared. */
const asUpdate = (machine: Machine): UpdateMachineRequest => ({
  name: machine.name,
  processId: machine.process.id,
  status: machine.status,
  externalIdentifier: machine.externalIdentifier ?? null,
  automaticCollectionEnabled: machine.automaticCollectionEnabled,
  serialNumber: machine.serialNumber ?? null,
  inventoryNumber: machine.inventoryNumber ?? null,
  boughtOn: machine.boughtOn ?? null,
  warrantyUntil: machine.warrantyUntil ?? null,
  expectedVersion: machine.version,
});

interface MachineValues {
  name: string;
  groupId: string;
  processId: string;
  serialNumber: string;
  inventoryNumber: string;
  boughtOn: string;
  warrantyUntil: string;
  icon: ItemIcon | null;
}
const valuesOf = (machine: Machine): MachineValues => ({
  name: machine.name,
  groupId: machine.workingGroup?.id ?? '',
  processId: machine.process.id,
  serialNumber: machine.serialNumber ?? '',
  inventoryNumber: machine.inventoryNumber ?? '',
  boughtOn: machine.boughtOn?.slice(0, 10) ?? '',
  warrantyUntil: machine.warrantyUntil?.slice(0, 10) ?? '',
  icon: machine.icon ?? null,
});

/** What the machine is and who looks after it. Save and Discard appear with the first change. */
function MachineCard({ machine }: { machine: Machine }) {
  const notify = useNotify();
  const { manageMachines, readGroups } = useMachineRights();
  const processes = useQuery(processesQuery());
  const groups = useQuery({ ...workingGroupsOptions, enabled: readGroups });
  const { control, register, handleSubmit, reset, formState, watch } = useForm<MachineValues>({
    defaultValues: valuesOf(machine),
    // The machine is read again now and then; what is being typed stays.
    values: valuesOf(machine),
    resetOptions: { keepDirtyValues: true },
  });
  const { isDirty, dirtyFields } = formState;
  const save = useMachineMutation(async (values: MachineValues) => {
    const { groupId: group, ...details } = dirtyFields;
    if (Object.values(details).some(Boolean)) {
      await updateMachine(machine.id, {
        ...asUpdate(machine),
        name: values.name.trim(),
        processId: values.processId,
        serialNumber: values.serialNumber.trim() || null,
        inventoryNumber: values.inventoryNumber.trim() || null,
        boughtOn: values.boughtOn || null,
        warrantyUntil: values.warrantyUntil || null,
        ...(details.icon && { icon: values.icon }),
      });
    }
    if (group) await setMachineWorkingGroup(machine.id, { groupId: values.groupId || null });
  });
  const submit = handleSubmit((values) =>
    save.mutate(values, {
      onSuccess: () => {
        reset(values, { keepDirtyValues: false });
        notify({ kind: 'success', title: 'Saved', subtitle: values.name.trim() });
      },
    }),
  );
  const text = (key: 'serialNumber' | 'inventoryNumber', label: string) => (
    <TextInput id={`mc-set-${key}`} labelText={label} maxLength={100} readOnly={!manageMachines} {...register(key)} />
  );
  const date = (key: 'boughtOn' | 'warrantyUntil', label: string) => (
    <Controller
      control={control}
      name={key}
      render={({ field }) => (
        <DateInput
          id={`mc-set-${key}`}
          labelText={label}
          value={field.value}
          onChange={field.onChange}
          readOnly={!manageMachines}
        />
      )}
    />
  );
  const known = processes.data?.items ?? [machine.process];
  return (
    <StackCard title="Machine">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="mc-two mc-fields">
          <Controller
            control={control}
            name="name"
            rules={{
              validate: (value) =>
                (value.trim() !== '' && value.trim().length <= 120) || 'Enter a name of up to 120 characters.',
            }}
            render={({ field, fieldState }) => (
              <TextInput
                id="mc-set-name"
                labelText="Name"
                readOnly={!manageMachines}
                invalid={Boolean(fieldState.error)}
                invalidText={fieldState.error?.message}
                {...field}
              />
            )}
          />
          {readGroups && (
            <Select id="mc-set-group" labelText="Working group" {...register('groupId')}>
              <SelectItem value="" text="Nobody yet" />
              {(groups.data?.items ?? (machine.workingGroup ? [machine.workingGroup] : [])).map((group) => (
                <SelectItem key={group.id} value={group.id} text={group.name} />
              ))}
            </Select>
          )}
          <Select id="mc-set-process" labelText="Process" disabled={!manageMachines} {...register('processId')}>
            {known
              .filter((process) => process.active || process.id === machine.process.id)
              .map((process) => (
                <SelectItem key={process.id} value={process.id} text={process.name} />
              ))}
          </Select>
          {text('serialNumber', 'Serial number')}
          {text('inventoryNumber', 'Inventory number')}
          {date('boughtOn', 'Bought')}
          {date('warrantyUntil', 'Warranty until')}
        </div>
        {manageMachines && (
          <div className="mc-gap">
            <Controller
              control={control}
              name="icon"
              render={({ field }) => (
                <IconField
                  first="machine"
                  value={field.value}
                  suggested={artOf(
                    watch('name'),
                    known.find((process) => process.id === watch('processId')),
                  )}
                  onChange={field.onChange}
                />
              )}
            />
          </div>
        )}
        {save.isError && (
          <p className="mc-error" role="alert">
            {machineErrorText(save.error)}
          </p>
        )}
        {isDirty && (
          <div className="mc-buttons mc-save">
            <Button type="submit" size="md" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
            <Button
              size="md"
              kind="ghost"
              onClick={() => {
                save.reset();
                reset(valuesOf(machine), { keepDirtyValues: false });
              }}
            >
              Discard
            </Button>
          </div>
        )}
      </form>
    </StackCard>
  );
}

const SettingRow = ({
  id,
  title,
  text,
  late,
  children,
}: {
  id?: string;
  title: string;
  text: ReactNode;
  late?: boolean;
  children?: ReactNode;
}) => (
  <li>
    <span>
      <strong id={id}>{title}</strong>
      <span className={late ? 'mc-help mc-late' : 'mc-help'}>{text}</span>
    </span>
    {children}
  </li>
);

const EditButton = ({ of, onClick, children = 'Edit' }: { of: string; onClick: () => void; children?: string }) => (
  <Button kind="ghost" size="sm" aria-label={`${children} ${of}`} onClick={onClick}>
    {children}
  </Button>
);

/** What the printer is connected to and does by itself; every row takes effect at once. */
function PrinterCard({ item, profile }: { item: MachineItem; profile: PrinterProfile | undefined }) {
  const machine = item.machine!;
  const can = useCan();
  const client = useQueryClient();
  const notify = useNotify();
  const seesConnection = can('printer_connectors.read');
  const { connection } = usePrinterConnection(machine.id, seesConnection && Boolean(profile));
  const { detection, offline } = useDetection(item);
  const [wizard, setWizard] = useState<{ step: StepKey; addDetected?: string } | null>(null);
  const [closing, setClosing] = useState(false);
  const canConnect = can('printer_connectors.manage');
  const assignment = connection?.assignment;
  const bambu = isBambuAdapter(assignment?.adapterKind);

  const change = useMachineMutation(({ run }: { run: () => Promise<unknown>; done: string }) => run());
  const apply = (run: () => Promise<unknown>, done: string) =>
    change.mutate(
      { run, done },
      {
        onSuccess: () => {
          setClosing(false);
          notify({ kind: 'success', title: done, subtitle: machine.name });
        },
        onError: (error) => notify({ kind: 'error', title: 'Not saved', subtitle: machineErrorText(error) }),
        onSettled: () => void client.invalidateQueries({ queryKey: connectorKeys.all }),
      },
    );
  const setEnabled = (enabled: boolean) =>
    apply(
      () => configurePrinterProfile(machine.id, { enabled, expectedVersion: profile!.version }),
      enabled ? 'The printer takes prints' : 'The printer takes no prints',
    );
  const setAssignment = (next: { autoDetectSpools?: boolean; cameraStreaming?: boolean }, done: string) =>
    apply(
      () =>
        updatePrinterConnectorAssignment(connection!.connector.id, assignment!.id, {
          adapterKind: assignment!.adapterKind,
          adapterSchemaVersion: assignment!.adapterSchemaVersion,
          settings:
            next.autoDetectSpools === undefined
              ? assignment!.settings
              : { ...assignment!.settings, autoDetectSpools: next.autoDetectSpools },
          enabled: assignment!.enabled,
          ...(next.cameraStreaming === undefined ? {} : { cameraStreaming: next.cameraStreaming }),
          end: false,
          expectedVersion: assignment!.version,
        }),
      done,
    );
  const toggle = (
    id: string,
    title: string,
    text: string,
    on: boolean,
    set: (on: boolean) => void,
    blocked = false,
  ) => (
    <SettingRow id={`${id}-title`} title={title} text={text}>
      <Toggle
        id={id}
        size="sm"
        aria-labelledby={`${id}-title`}
        labelA="Off"
        labelB="On"
        toggled={on}
        disabled={change.isPending || blocked}
        onToggle={set}
      />
    </SettingRow>
  );
  const wizardDialog = wizard && (
    <MachineSetupWizard
      open
      machine={machine}
      profile={profile}
      connection={connection}
      initialStep={wizard.step}
      detection={detection}
      addDetected={wizard.addDetected}
      onClose={() => setWizard(null)}
    />
  );
  if (!profile) {
    return (
      <StackCard title="Printer">
        <p className="mc-quiet">
          Not set up yet. With a printer profile this machine can take prints and track the spools in its slots.
        </p>
        <div className="mc-buttons mc-gap">
          <Button kind="tertiary" size="md" onClick={() => setWizard({ step: 'machine' })}>
            Set up the printer
          </Button>
        </div>
        {wizardDialog}
      </StackCard>
    );
  }
  const units = profile.inputUnits.filter((unit) => unit.enabled).sort((a, b) => a.position - b.position);
  const inputs = units
    .map((unit) => {
      const count = profile.slots.filter((slot) => slot.inputUnitId === unit.id && slot.status !== 'retired').length;
      return `${unit.name} with ${plural(count, 'slot')}`;
    })
    .join(', ');
  const heard = connection?.connector.lastHeartbeatAt;
  const troubled = offline || assignment?.runtimeState === 'degraded';
  const connectionText = !connection
    ? 'Not connected, prints are entered by hand'
    : troubled
      ? [
          assignment?.runtimeState === 'degraded' ? 'Has a problem' : 'Offline',
          assignment?.runtimeErrorCode && connectorDiagnostic(assignment.runtimeErrorCode),
          heard && `last heard of ${formatRelative(heard)}`,
        ]
          .filter(Boolean)
          .join(', ')
      : `Online through “${connection.connector.name}”`;
  return (
    <StackCard title="Printer">
      <ul className="mc-setrows">
        <SettingRow title="Model" text={modelById(profile.model)?.label ?? 'Other 3D printer'}>
          <EditButton of="model" onClick={() => setWizard({ step: 'machine' })} />
        </SettingRow>
        {seesConnection && (
          <SettingRow title="Connection" late={troubled} text={connectionText}>
            {canConnect && (
              <EditButton of={connection ? 'connection' : 'printer'} onClick={() => setWizard({ step: 'connection' })}>
                {connection ? 'Edit' : 'Connect'}
              </EditButton>
            )}
          </SettingRow>
        )}
        <SettingRow title="Spool inputs" text={inputs || 'None set up'}>
          <EditButton of="spool inputs" onClick={() => setWizard({ step: 'spools' })} />
        </SettingRow>
        {missingUnits(detection, profileUnitRefs(profile)).map((unit) => (
          <SettingRow key={unit.externalId} late title={unit.label} text="The printer reports it, but it is not set up">
            <EditButton of={unit.label} onClick={() => setWizard({ step: 'spools', addDetected: unit.externalId })}>
              Add
            </EditButton>
          </SettingRow>
        ))}
        {toggle(
          'mc-takes',
          'Take prints',
          'The app talks to this printer and accepts its prints',
          profile.enabled,
          (on) => (on ? setEnabled(true) : setClosing(true)),
        )}
        {toggle(
          'mc-record',
          'Record prints',
          'Every print becomes a run by itself',
          machine.automaticCollectionEnabled,
          (on) =>
            apply(
              () =>
                updateMachine(machine.id, {
                  ...asUpdate(machine),
                  automaticCollectionEnabled: on,
                  // The database only allows an external identifier together with automatic collection.
                  externalIdentifier: on ? (machine.externalIdentifier ?? null) : null,
                }),
              on ? 'Prints are recorded' : 'Prints are entered by hand',
            ),
          !profile.enabled,
        )}
        {bambu &&
          canConnect &&
          toggle(
            'mc-tag',
            'Mount spools by their tag',
            'A known spool is mounted as soon as the printer reads it',
            assignment?.settings.autoDetectSpools === true,
            (on) =>
              setAssignment({ autoDetectSpools: on }, on ? 'Spools mount themselves' : 'Spools are mounted by hand'),
            !profile.enabled,
          )}
        {bambu &&
          canConnect &&
          toggle(
            'mc-camera',
            'Camera on the screens',
            'Screens in the makerspace may show its picture',
            assignment?.cameraStreaming === true,
            (on) =>
              setAssignment(
                { cameraStreaming: on },
                on ? 'Screens may show the camera' : 'Screens do not show the camera',
              ),
            !profile.enabled,
          )}
      </ul>
      <DestructiveActionDialog
        open={closing}
        title="Take no more prints?"
        fate="none"
        confirmLabel="Take no prints"
        pending={change.isPending}
        error={change.isError ? machineErrorText(change.error) : undefined}
        onClose={() => setClosing(false)}
        onConfirm={() => setEnabled(false)}
      >
        <p>{machine.name} accepts no new prints until you turn this on again. Its prints and history stay.</p>
      </DestructiveActionDialog>
      {wizardDialog}
    </StackCard>
  );
}

function RetireCard({ machine }: { machine: Machine }) {
  const notify = useNotify();
  const [deleting, setDeleting] = useState(false);
  const retired = machine.status === 'retired';
  const change = useMachineMutation(() =>
    updateMachine(machine.id, { ...asUpdate(machine), status: retired ? 'active' : 'retired' }),
  );
  return (
    <StackCard title={retired ? 'Retired' : 'Out of service'}>
      <p className="mc-quiet">
        {retired
          ? 'It takes no jobs and is hidden in the list.'
          : 'A retired machine takes no jobs and leaves the list. Its runs and history stay.'}
      </p>
      {change.isError && (
        <p className="mc-error" role="alert">
          {machineErrorText(change.error)}
        </p>
      )}
      <div className="mc-buttons mc-gap">
        <Button
          kind="tertiary"
          size="md"
          disabled={change.isPending}
          onClick={() =>
            change.mutate(undefined, {
              onSuccess: () =>
                notify({ kind: 'success', title: retired ? 'In use again' : 'Retired', subtitle: machine.name }),
            })
          }
        >
          {retired ? 'Use again' : 'Retire'}
        </Button>
        {machine.jobCount === 0 && (
          <Button kind="danger--ghost" size="md" renderIcon={TrashCan} onClick={() => setDeleting(true)}>
            Delete
          </Button>
        )}
      </div>
      <DeleteMachineModal machine={machine} open={deleting} onClose={() => setDeleting(false)} />
    </StackCard>
  );
}

/** What it is, what the printer does by itself, and beside them its place on the website and taking it out of use. */
export function MachineSettings({
  item,
  profile,
  isPrinter,
}: {
  item: MachineItem;
  profile: PrinterProfile | undefined;
  isPrinter: boolean;
}) {
  const { manageMachines, manageGroups } = useMachineRights();
  const machine = item.machine!;
  return (
    <div className="mc-page mc-page--settings">
      <div className="mc-main">
        {(manageMachines || manageGroups) && <MachineCard machine={machine} />}
        {isPrinter && manageMachines && <PrinterCard item={item} profile={profile} />}
      </div>
      <div className="mc-main">
        <MachineOnWebsite machineId={machine.id} />
        {manageMachines && <RetireCard machine={machine} />}
      </div>
    </div>
  );
}
