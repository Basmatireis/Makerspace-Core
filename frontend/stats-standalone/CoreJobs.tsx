import type { MouseEvent } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Button, Tag } from '@carbon/react';
import { ArrowLeft } from '@carbon/icons-react';
import { Link, useSearchParams } from 'react-router-dom';
import { queryClient } from '../src/api/query-client';
import { useNotify } from '../src/app/toasts';
import { ProtectedRoute } from '../src/features/auth/auth';
import { JobsPage } from '../src/features/machinelogbook/JobsPage';
import { dimension } from './compute';
import { setExtras, startJobsApi, type Extra } from './jobsApi';
import { typeName } from './ledger';

startJobsApi();
const LABELS: Record<Extra['key'], string> = { machine: 'Machine', process: 'Process', material: 'Material', article: 'Material', group: 'Pricing group', unpaid: 'Billing' };
const named = (key: Extra['key'], id: string) => (key === 'unpaid' ? 'Not paid' : key === 'article' ? [typeName(id.split('/')[0]), ...id.split('/').slice(1)].join(', ') : dimension(key).name(id));
let used = '[]';
/** The page does not know these filters, so what it kept from before is no longer right. */
function remember(text: string, extras: Extra[]) { if (text === used) return; used = text; setExtras(extras); queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'auth' }); }
/** Core's own Jobs page. What it cannot filter by yet stands above it. */
export function CoreJobs() {
  const [params, setParams] = useSearchParams(); const notify = useNotify(); const text = params.get('more') ?? '[]';
  const extras = JSON.parse(text) as Extra[]; remember(text, extras);
  const put = (next: Extra[]) => setParams((old) => { const all = new URLSearchParams(old); if (next.length) all.set('more', JSON.stringify(next)); else all.delete('more'); all.delete('page'); return all; }, { replace: true });
  const stay = (event: MouseEvent) => {
    const target = event.target as Element; const link = target.closest('a'); const row = target.closest('tr.mj-row-clickable');
    if (link ? link.getAttribute('href')?.startsWith('/statistics') : !row || window.matchMedia('(min-width: 66rem)').matches) return;
    event.preventDefault(); event.stopPropagation(); notify({ kind: 'info', title: 'Die Seite des Jobs ist nicht Teil des Entwurfs' });
  };
  return (
    <div role="presentation" onClickCapture={stay}><QueryClientProvider client={queryClient}><ProtectedRoute>
      {params.has('from-statistics') && <div className="st-chips st-from"><Button as={Link} to={`/statistics?tab=${params.get('from-statistics')}`} kind="ghost" size="sm" renderIcon={ArrowLeft}>Back to Statistics</Button>
        {extras.map((extra) => <Tag key={extra.key} type="high-contrast" size="md" filter title="Remove filter" onClose={() => put(extras.filter((item) => item !== extra))}>{`${LABELS[extra.key]}: ${extra.ids.map((id) => named(extra.key, id)).join(', ')}`}</Tag>)}</div>}
      <JobsPage key={text} />
    </ProtectedRoute></QueryClientProvider></div>
  );
}
