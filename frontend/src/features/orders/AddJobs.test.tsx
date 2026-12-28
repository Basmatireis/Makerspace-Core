import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { as, at, everything, ids, order } from './testData';

vi.mock('@carbon/charts-react', () => ({ LineChart: () => <div />, SimpleBarChart: () => <div /> }));

const job = (n: number, title: string) => ({
  kind: 'job',
  id: `job-${n}`,
  displayId: `J-2026-00000${n}`,
  title,
  runCount: 1,
  machineId: 'm',
  machineName: 'Laser',
  customer: { kind: 'organization', id: ids.customer, displayName: 'Example institute' },
  status: 'successful',
  source: 'manual',
  startedAt: at,
  endsAt: at,
  effectivePrice: '12.50',
  billing: { state: 'not_on_order' },
  version: 10 + n,
});

/** Serves a draft whose version rises with every added job; `refuse` names a job the API turns down. */
function serve(options: { refuse?: string } = {}) {
  let version = 2;
  let jobs = [job(1, 'Gear'), job(2, 'Lamp shade'), job(3, 'Cable clips')];
  const bodies: Record<string, unknown>[] = [];
  const state = { bodies, refuse: options.refuse };
  as(everything);
  server.use(
    http.get(`*/api/v1/orders/${ids.order}`, () => HttpResponse.json(order({ version }))),
    http.get('*/api/v1/machine-logbook/work-items', () =>
      HttpResponse.json({ items: jobs, page: 1, pageSize: 100, total: jobs.length }),
    ),
    http.post(`*/api/v1/orders/${ids.order}/items`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      bodies.push(body);
      if (body.machineJobId === state.refuse)
        return HttpResponse.json({ code: 'stale_write', message: 'The job was changed' }, { status: 409 });
      version += 1;
      jobs = jobs.filter((item) => item.id !== body.machineJobId);
      return HttpResponse.json(order({ version }), { status: 201 });
    }),
  );
  return state;
}

async function openPicker(user: ReturnType<typeof userEvent.setup>) {
  renderRoute(<App />, `/orders/${ids.order}`);
  await user.click(await screen.findByRole('button', { name: 'Add item' }));
  const titled = async (title: string) =>
    (await screen.findByRole('heading', { name: title })).closest<HTMLElement>('[role="dialog"]')!;
  const choice = await titled('Add to order');
  await user.click(within(choice).getByText('Finished jobs'));
  await user.click(within(choice).getByRole('button', { name: 'Continue' }));
  const dialog = await titled('Add jobs');
  await within(dialog).findByText('Gear');
  return dialog;
}

it('adds several jobs one after the other, also those a later search hides', async () => {
  const { bodies } = serve();
  const user = userEvent.setup();
  const dialog = await openPicker(user);
  expect(within(dialog).getByRole('button', { name: 'Add jobs' })).toBeDisabled();
  await user.click(within(dialog).getByText('Gear'));
  await user.type(within(dialog).getByRole('searchbox'), 'cable');
  expect(within(dialog).queryByText('Gear')).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole('checkbox', { name: 'Select J-2026-000003' }));
  await user.click(within(dialog).getByRole('button', { name: 'Add 2 jobs' }));
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Add jobs' })).not.toBeInTheDocument());
  expect(bodies).toEqual([
    { kind: 'machine_job', machineJobId: 'job-1', expectedJobVersion: 11, expectedVersion: 2 },
    { kind: 'machine_job', machineJobId: 'job-3', expectedJobVersion: 13, expectedVersion: 3 },
  ]);
});

it('selects and clears all jobs shown', async () => {
  serve();
  const user = userEvent.setup();
  const dialog = await openPicker(user);
  const all = within(dialog).getByRole('checkbox', { name: 'Select all jobs shown' });
  await user.click(all);
  expect(within(dialog).getByRole('button', { name: 'Add 3 jobs' })).toBeEnabled();
  await user.click(within(dialog).getByText('Gear'));
  expect(within(dialog).getByRole('button', { name: 'Add 2 jobs' })).toBeEnabled();
  await user.click(all);
  await user.click(all);
  expect(within(dialog).getByRole('button', { name: 'Add jobs' })).toBeDisabled();
});

it('stops at a refused job, names it and keeps the rest selected for another try', async () => {
  const state = serve({ refuse: 'job-2' });
  const user = userEvent.setup();
  const dialog = await openPicker(user);
  await user.click(within(dialog).getByRole('checkbox', { name: 'Select all jobs shown' }));
  await user.click(within(dialog).getByRole('button', { name: 'Add 3 jobs' }));
  expect(await within(dialog).findByText('J-2026-000002 could not be added')).toBeInTheDocument();
  expect(within(dialog).getByText('1 job was added before it. The job was changed')).toBeInTheDocument();
  expect(within(dialog).queryByText('Gear')).not.toBeInTheDocument();
  state.refuse = undefined;
  await user.click(within(dialog).getByRole('button', { name: 'Add 2 jobs' }));
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Add jobs' })).not.toBeInTheDocument());
  expect(state.bodies.slice(2)).toMatchObject([
    { machineJobId: 'job-2', expectedVersion: 3 },
    { machineJobId: 'job-3', expectedVersion: 4 },
  ]);
});
