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

const choices = () => within(screen.getByRole('table', { name: 'What can be added' }));
async function openSearch(user: ReturnType<typeof userEvent.setup>) {
  renderRoute(<App />, `/orders/${ids.order}`);
  await user.click(await screen.findByRole('button', { name: 'Add item' }));
  await screen.findByText('Gear');
  return screen.getByRole('searchbox', { name: 'Search what to add' });
}

it('finds a job by its text, adds it and stays open for the next', async () => {
  const { bodies } = serve();
  const user = userEvent.setup();
  const search = await openSearch(user);
  expect(search).toHaveFocus();
  await user.type(search, 'cable');
  expect(screen.queryByText('Gear')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Add Cable clips' }));
  await waitFor(() => expect(search).toHaveValue(''));
  await waitFor(() => expect(choices().queryByText('Cable clips')).not.toBeInTheDocument());
  await user.click(screen.getByRole('button', { name: 'Add Gear' }));
  await waitFor(() =>
    expect(bodies).toEqual([
      { kind: 'machine_job', machineJobId: 'job-3', expectedJobVersion: 13, expectedVersion: 2 },
      { kind: 'machine_job', machineJobId: 'job-1', expectedJobVersion: 11, expectedVersion: 3 },
    ]),
  );
});

it('adds all jobs at once, stops at a refused one, names it and keeps the rest for another try', async () => {
  const state = serve({ refuse: 'job-2' });
  const user = userEvent.setup();
  await openSearch(user);
  await user.click(screen.getByRole('button', { name: 'Add all 3 jobs' }));
  expect(await screen.findByText('J-2026-000002 could not be added')).toBeInTheDocument();
  expect(screen.getByText('1 job was added before it. The job was changed')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText('Gear')).not.toBeInTheDocument());
  state.refuse = undefined;
  await user.click(screen.getByRole('button', { name: 'Add all 2 jobs' }));
  await waitFor(() => expect(state.bodies).toHaveLength(4));
  expect(state.bodies.slice(2)).toMatchObject([
    { machineJobId: 'job-2', expectedVersion: 3 },
    { machineJobId: 'job-3', expectedVersion: 4 },
  ]);
});

it('adds what was typed as a custom line with its own price', async () => {
  const { bodies } = serve();
  const user = userEvent.setup();
  await user.type(await openSearch(user), 'Cutting help');
  await user.click(screen.getByRole('button', { name: 'Add “Cutting help”' }));
  await user.type(screen.getByLabelText('Unit price (€)'), '7,5');
  await user.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() =>
    expect(bodies).toEqual([
      {
        kind: 'manual',
        description: 'Cutting help',
        unitPrice: '7.5',
        quantity: '1',
        unit: 'piece',
        expectedVersion: 2,
      },
    ]),
  );
});
