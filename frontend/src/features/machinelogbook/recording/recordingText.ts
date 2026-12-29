import type {
  MachineRunCommand,
  MachineRunCommandKind,
  MachineRunConsumptionReason,
  MachineRunConsumptionStatus,
  MachineRunPreview,
  MachineRunTimelapseStatus,
} from '../../../api/generated/models';
import { ApiError } from '../../../api/http-client';
import { formatQuantity } from '../shared/format';

export const internalStorageTitle = 'Print file on the printer’s internal storage';
export const internalStorageMessage =
  'This print was started from the printer’s internal storage. The connector can only read USB or SD storage, so Core cannot get the 3MF: there is no preview, filament estimate or slicer-based consumption. Upload the 3MF here to get the preview, filament estimate and consumption, or record the material manually. Start prints from a USB stick (or SD card) to have them recorded automatically.';

export const internalStorageShortMessage =
  'Started from the printer’s internal storage, so Core has no 3MF. Upload it on the run page or record the material manually.';

/** True for a run whose 3MF is on the printer's internal storage, where the connector cannot read it. */
export function isOnInternalStorage(status: MachineRunConsumptionStatus | null | undefined): boolean {
  return status?.reason === 'artifact_on_internal_storage';
}

/** One sentence per reason code the backend derives; the codes are a closed set of the API contract. */
const consumptionReasonText: Record<MachineRunConsumptionReason, string> = {
  artifact_not_found_on_printer:
    'The printer no longer had the print file, so Core could not read the planned filament weights.',
  artifact_on_internal_storage: internalStorageMessage,
  artifact_retrieval_failed: 'The connector could not fetch the print file from the printer.',
  artifact_upload_failed: 'The connector fetched the print file but could not hand it over to Core.',
  artifact_rejected: 'Core rejected the print file because it is not a valid 3MF.',
  no_slicer_weights_in_artifact: 'The print file does not contain filament weights from the slicer.',
  gcode_estimate_unavailable: 'The weights could not be estimated from the G-code in the print file.',
  cancelled_before_first_layer: 'The print was cancelled before the first layer, so no filament was used.',
  outcome_unknown: 'The machine did not report how the print ended, so the consumption cannot be settled.',
  slot_without_spool_assignment: 'The filament slot used for this print has no spool assigned in Core.',
  no_spool_mapping: 'The reported filament could not be mapped to a spool of the inventory.',
  connector_offline_during_run: 'The connector was offline while the print ran and missed the consumption data.',
  inventory_not_booked: 'The consumption is known, but it has not been booked from the inventory yet.',
  consumption_pending: 'The machine has not sent the final consumption report yet.',
  run_in_progress: 'The run is still in progress. Consumption is recorded when it ends.',
  consumption_not_reported: 'The machine did not report any consumption for this run.',
  segment_without_spool: 'A spool that took over during the print could not be matched to a spool in Core.',
  spool_not_registered:
    'The printer read the RFID tag of a spool that nobody has registered yet. Confirm the spool, and its material is booked.',
  segment_quantity_unavailable:
    'The spool changed during the print, but the filament could not be split between the spools.',
};

const consumptionTitle: Record<MachineRunConsumptionStatus['state'], string> = {
  recorded: 'Material recorded',
  partial: 'Material only partly recorded',
  missing: 'Material not recorded',
  pending: 'Material pending',
};

/** Refinements of a reason by its `detail` code; the detail is then explained and not shown raw. */
const consumptionDetailText: Record<string, Record<string, string>> = {
  artifact_retrieval_failed: {
    ftps_timeout:
      'The printer’s file storage stopped answering, so the connector could not fetch the print file. Restart the printer; the connector fetches the file afterwards while the printer still has it.',
    ftps_connection_limit:
      'The printer refused access to its file storage because too many connections were open, so the connector could not fetch the print file. Restart the printer after the current print; the connector fetches the file afterwards while the printer still has it.',
    ftps_authentication_failed:
      'The printer rejected the access code, so the connector could not fetch the print file. Check the access code in the printer setup.',
    ftps_control_connect_failed:
      'The connector could not reach the printer’s file storage (port 990), so it could not fetch the print file.',
  },
  artifact_rejected: {
    artifact_too_large:
      'The print file was rejected on the way to Core: the proxy in front of Core answered 413 (file too large). Raise the proxy’s body size limit or let the connector reach Core directly.',
  },
};

/** Why a recorded run has no print file, when the consumption status names a print-file problem; null otherwise. */
export function printFileMissingMessage(status: MachineRunConsumptionStatus | null | undefined): string | null {
  if (!status?.reason?.startsWith('artifact_')) return null;
  return consumptionReasonMessage(status.reason, status.detail);
}

const detailMessage = (reason: string | null | undefined, detail: string | null | undefined) =>
  (reason && detail ? consumptionDetailText[reason]?.[detail] : undefined) ?? null;

/** Human-readable message for a reason code; unknown codes (newer backend) fall back to a generic line. */
export function consumptionReasonMessage(reason: string | null | undefined, detail?: string | null): string {
  if (!reason) return 'The reason is not known.';
  const specific = detailMessage(reason, detail);
  if (specific) return specific;
  return (consumptionReasonText as Record<string, string>)[reason] ?? 'The reason is not known.';
}

/** True when nothing is missing although no material is booked: the print was cancelled before its first layer. */
export const usedNoMaterial = (status: MachineRunConsumptionStatus | null | undefined) =>
  status?.state === 'missing' && status.reason === 'cancelled_before_first_layer';

/** True when a person still has to do something about a run's material (the backend's consumption_unconfirmed). */
export const consumptionNeedsSomeone = (status: MachineRunConsumptionStatus | null | undefined) =>
  !!status && (status.state === 'missing' || status.state === 'partial') && !usedNoMaterial(status);

/** Notice for a run whose consumption is not (fully) recorded; null when there is nothing to explain. */
export function consumptionNotice(status: MachineRunConsumptionStatus | null | undefined) {
  if (!status || status.state === 'recorded') return null;
  const internal = isOnInternalStorage(status);
  const none = usedNoMaterial(status);
  return {
    kind: (status.state === 'pending' && !internal) || none ? ('info' as const) : ('warning' as const),
    title: none ? 'No material used' : internal ? internalStorageTitle : consumptionTitle[status.state],
    message: consumptionReasonMessage(status.reason, status.detail),
    detail: detailMessage(status.reason, status.detail) ? null : status.detail,
  };
}

const commandKindText: Record<MachineRunCommandKind, string> = {
  refetch_artifact: 'Fetching the print file again',
  recompute_consumption: 'Recalculating consumption',
};

export const commandKindLabel = (kind: MachineRunCommandKind) => commandKindText[kind];

export const isCommandOpen = (command: MachineRunCommand) =>
  command.state === 'requested' || command.state === 'running';

/** The newest command of one kind, if any. */
export function latestCommand(commands: MachineRunCommand[], kind: MachineRunCommandKind) {
  return commands
    .filter((command) => command.kind === kind)
    .sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime())[0];
}

const commandStateText: Record<MachineRunCommand['state'], string> = {
  requested: 'Requested, waiting for the connector',
  running: 'Running',
  succeeded: 'Done',
  failed: 'Failed',
};

export function commandStateLabel(command: MachineRunCommand) {
  const base = commandStateText[command.state];
  return command.state === 'failed' && command.reasonCode ? `${base} (${command.reasonCode.replace(/_/g, ' ')})` : base;
}

const commandErrorText: Record<string, string> = {
  run_command_rate_limited:
    'Too many requests for this run. At most five commands are accepted per run and hour; try again later.',
  run_not_recorded: 'Only recorded runs can be fetched or recalculated.',
  run_running: 'The run is still running. Try again when it has ended.',
  run_connector_unavailable: 'The connector of this run is no longer assigned or active.',
  connector_commands_unavailable: 'The connector is too old to take commands. Update it first.',
  run_artifact_missing: 'Core has no print file for this run. Fetch the print file again first.',
};

/** Message for a failed command request, including the rate limit (429). */
export function commandErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const code = error.data?.code;
    if (code && commandErrorText[code]) return commandErrorText[code];
    if (error.status === 429) return commandErrorText.run_command_rate_limited;
  }
  return 'The request could not be sent. Reload the page and try again.';
}

/** Label of a preview in the viewer: "Plate 2", "Model" or "Preview". */
export function previewLabel(preview: Pick<MachineRunPreview, 'role' | 'plateNumber'>) {
  if (preview.role === 'plate') return preview.plateNumber != null ? `Plate ${preview.plateNumber}` : 'Plate';
  return preview.role === 'model' ? 'Model' : 'Preview';
}

const timelapseReasonText: Record<string, string> = {
  timelapse_not_recorded: 'The printer has no timelapse video for this print.',
  timelapse_ambiguous: 'Several videos on the printer could belong to this print, so none was taken.',
  timelapse_baseline_missing:
    'The connector did not know which videos existed before the print started, so it could not tell which one is new.',
  timelapse_too_large: 'The video is larger than the configured limit and was not stored.',
  timelapse_retrieval_failed: 'The connector could not fetch the video from the printer.',
  timelapse_upload_failed: 'The connector could not hand the video over to Core.',
  timelapse_disabled: 'Timelapse collection is switched off.',
  timelapse_unsupported_adapter: 'This kind of printer does not provide timelapses to Core.',
};

export type TimelapseMessage = { title: string; message: string };

/** What to say when a run has no playable timelapse; null while a video is available. */
export function timelapseMessage(status: MachineRunTimelapseStatus | null | undefined): TimelapseMessage | null {
  if (!status) return { title: 'No timelapse', message: 'No timelapse was recorded for this run.' };
  const reason = status.reason ? (timelapseReasonText[status.reason] ?? null) : null;
  switch (status.state) {
    case 'available':
      return null;
    case 'pending':
      return { title: 'Timelapse pending', message: 'The connector is still collecting the video from the printer.' };
    case 'not_found':
      return { title: 'No timelapse found', message: reason ?? timelapseReasonText.timelapse_not_recorded };
    case 'failed':
      return { title: 'Timelapse failed', message: reason ?? 'The timelapse could not be collected.' };
    case 'skipped':
      return {
        title: 'Timelapse skipped',
        message: reason ?? 'The timelapse was skipped.',
      };
    case 'expired':
      return { title: 'Timelapse expired', message: 'The video was removed after its retention period.' };
  }
}

export const formatFileSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${formatQuantity(bytes / (1024 * 1024), 1)} MB` : `${formatQuantity(bytes / 1024, 0)} kB`;
