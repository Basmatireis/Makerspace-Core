import { Select, SelectItem } from '@carbon/react';
import type { WorkingGroupSummary } from '../../api/generated/models';
import { EXTERNAL_BUDGET, SHARED_BUDGET } from './projectModel';

/** The budget that pays; independent of the group a project or an event belongs to. */
export function BudgetSelect({
  id,
  groups,
  value,
  disabled,
  helperText,
  onChange,
}: {
  id: string;
  groups: readonly Pick<WorkingGroupSummary, 'id' | 'name'>[];
  value: string;
  disabled?: boolean;
  helperText?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      id={id}
      labelText="Budget"
      helperText={helperText}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {value === '' && <SelectItem value="" text="Choose a budget" />}
      {groups.map((group) => (
        <SelectItem key={group.id} value={group.id} text={group.name} />
      ))}
      <SelectItem value="shared" text={SHARED_BUDGET} />
      <SelectItem value="external" text={EXTERNAL_BUDGET} />
    </Select>
  );
}
