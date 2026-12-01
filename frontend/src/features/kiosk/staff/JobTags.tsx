import { Tag } from '@carbon/react';
import type { MachineRunOutcome, MachineRunState } from '../../../api/generated/models';
import { runStatus } from './status';

export function RunStatusTag({ state, outcome }: { state: MachineRunState; outcome: MachineRunOutcome | null }) {
  const tag = runStatus(state, outcome);
  return (
    <Tag type={tag.type} size="sm">
      {tag.label}
    </Tag>
  );
}
