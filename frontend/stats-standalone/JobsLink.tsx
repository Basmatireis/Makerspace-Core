import { Button } from '@carbon/react';
import { ArrowRight } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import type { Extra } from './jobsApi';
import { useStats } from './store';

/** Leads to the Jobs page with the filters that give exactly the jobs behind a number. */
export function JobsLink({ tab, count, what = 'jobs', from, to, machine, outcome, billing, search, more = [] }: { /** Only this job. */ search?: string; tab: string; count: number; what?: string; from?: string; to?: string; machine?: string; outcome?: 'successful' | 'failed'; billing?: 'not_on_order' | 'on_order'; more?: Extra[] }) {
  const { range, filter } = useStats();
  const params = new URLSearchParams({ period: 'custom', from: from ?? range.from, to: to ?? range.to }); const extras = [...more];
  if (search) params.set('q', search);
  if (outcome) params.set('outcome', outcome);
  if (billing) params.set('billing', billing);
  const machines = machine ? [machine] : (filter.machine ?? []);
  for (const [key, ids] of [['machine', machines], ['process', machine ? [] : (filter.process ?? [])]] as const) { if (ids.length === 1) params.set(key, ids[0]); else if (ids.length) extras.push({ key, ids }); }
  for (const key of ['material', 'group'] as const) if (filter[key]?.length && !more.some((extra) => extra.key === key)) extras.push({ key, ids: filter[key] });
  if (extras.length) params.set('more', JSON.stringify(extras));
  params.set('from-statistics', tab);
  const text = search ? 'Show this job' : `Show ${count.toLocaleString('en-GB')} ${what}`;
  return count ? <Button as={Link} to={`/workshop/jobs?${params}`} kind="tertiary" size="md" renderIcon={ArrowRight}>{text}</Button> : null;
}
