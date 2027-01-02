import { Button } from '@carbon/react';
import { ArrowRight } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import { writeList } from '../../app/listParam';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { machineLogbookPaths } from '../machinelogbook/shared/paths';
import { NO_GROUP } from './data';
import { useStats } from './store';

type Props = {
  count: number;
  what?: string;
  /** Only this job. */
  search?: string;
  from?: string;
  to?: string;
  machine?: string;
  material?: string;
  /** Articles the material came from. */
  articles?: string[];
  group?: string;
  outcome?: ('successful' | 'partial_failure' | 'failed')[];
  billing?: 'not_on_order' | 'on_order';
  unpaid?: boolean;
};
/** Leads to the Jobs page with the filters that give exactly the jobs behind a number. */
export function JobsLink({
  count,
  what,
  search,
  machine,
  material,
  articles,
  group,
  outcome,
  billing,
  unpaid,
  ...days
}: Props) {
  const { range, filter } = useStats();
  const user = useCurrentUser();
  const groups = group === undefined ? (filter.group ?? []) : [group];
  // The list cannot be asked for jobs without a pricing group.
  if (!count || !hasPermission(user, PermissionId.machine_jobsread) || groups.includes(NO_GROUP)) return null;
  if (unpaid && !hasPermission(user, PermissionId.ordersread)) return null;
  const params = new URLSearchParams({ period: 'custom', from: days.from ?? range.from, to: days.to ?? range.to });
  const put = (key: string, values: (string | undefined)[] = []) => {
    const given = values.filter((value) => value !== undefined);
    if (given.length) params.set(key, writeList(given));
  };
  if (search) params.set('q', search);
  put('outcome', outcome);
  put('billing', [billing]);
  put('unpaid', [unpaid ? 'yes' : undefined]);
  put('machine', machine ? [machine] : filter.machine);
  put('process', machine ? [] : filter.process);
  put('material', material ? [material] : filter.material);
  put('article', articles);
  put('group', groups);
  const text = search
    ? 'Show this job'
    : `Show ${count.toLocaleString('en-GB')} ${what ?? (count === 1 ? 'job' : 'jobs')}`;
  return (
    <Button as={Link} to={`${machineLogbookPaths.jobs()}?${params}`} kind="tertiary" size="md" renderIcon={ArrowRight}>
      {text}
    </Button>
  );
}
