import type { MachineCondition } from '../../../api/generated/models';

/** Whether a machine in this condition takes no new jobs: maintenance and out of order. */
export const conditionBlocks = (condition: MachineCondition | undefined) =>
  condition?.status === 'maintenance' || condition?.status === 'out_of_order';
