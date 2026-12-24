import type { MachineCondition } from '../../../api/generated/models';

import { backAround } from '../../workinggroups/statusModel';

/** The note and back-around date of a machine's status, for example "Nozzle clogged · back around 3 Dec". */
export const machineConditionDetail = (condition: MachineCondition) =>
  condition.status === 'ok' ? '' : [condition.note, backAround(condition.until)].filter(Boolean).join(' · ');

/** Whether a machine in this condition takes no new jobs: maintenance and out of order. */
export const conditionBlocks = (condition: MachineCondition | undefined) =>
  condition?.status === 'maintenance' || condition?.status === 'out_of_order';
