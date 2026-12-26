import type { WorkingGroupBudgetChoice } from '../../api/generated/models';

/** Who pays, as one value for a select: a group id, `shared` or `external`. */
export const budgetValue = (source: WorkingGroupBudgetChoice['source'], groupId?: string | null) =>
  source === 'group' ? (groupId ?? '') : source;

export const budgetChoice = (value: string): WorkingGroupBudgetChoice =>
  value === 'shared' || value === 'external' ? { source: value } : { source: 'group', groupId: value };
