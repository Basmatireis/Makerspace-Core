import type { MachineJobStatus, MachineRunOutcome, MachineRunState } from '../../../api/generated/models';

type TagType = 'blue' | 'green' | 'red' | 'teal' | 'gray' | 'warm-gray' | 'purple';
export const jobStatusTag: Record<MachineJobStatus, { type: TagType; label: string }> = {
  planned: { type: 'gray', label: 'Planned' },
  running: { type: 'blue', label: 'Running' },
  needs_outcome: { type: 'purple', label: 'Needs outcome' },
  successful: { type: 'green', label: 'Successful' },
  partial_failure: { type: 'warm-gray', label: 'Partial failure' },
  failed: { type: 'red', label: 'Failed' },
  cancelled: { type: 'gray', label: 'Cancelled' },
};

const runOutcomeTag: Record<MachineRunOutcome, { type: TagType; label: string }> = {
  successful: { type: 'green', label: 'Successful' },
  partial_failure: { type: 'warm-gray', label: 'Partial failure' },
  failed: { type: 'red', label: 'Failed' },
  cancelled: { type: 'gray', label: 'Cancelled' },
};

const runStateTag: Record<MachineRunState, { type: TagType; label: string }> = {
  running: { type: 'blue', label: 'Running' },
  finished: { type: 'teal', label: 'Finished' },
  failed: { type: 'red', label: 'Failed' },
  cancelled: { type: 'gray', label: 'Cancelled' },
  unknown: { type: 'gray', label: 'Unknown' },
  replaced: { type: 'gray', label: 'Replaced' },
};

/** A run's status: the outcome once there is one, else its state. */
export function runStatus(state: MachineRunState, outcome: MachineRunOutcome | null) {
  return state !== 'running' && outcome ? runOutcomeTag[outcome] : runStateTag[state];
}
