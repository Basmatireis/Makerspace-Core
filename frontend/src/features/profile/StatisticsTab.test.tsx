import { http, HttpResponse } from 'msw';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type {
  PersonalDashboard,
  PersonalJobStatistics,
  PersonalOrder,
  PersonalRecentJob,
} from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const page = '/profile?tab=statistics';
const orderA = '0192f6f8-743e-7c77-a349-cd07c3e8c001';
const orderB = '0192f6f8-743e-7c77-a349-cd07c3e8c002';
const jobA = '0192f6f8-743e-7c77-a349-cd07c3e8c003';

function order(
  id: string,
  reference: string,
  outstanding: string,
  overrides: Partial<PersonalOrder> = {},
): PersonalOrder {
  return {
    id,
    reference,
    status: 'finalized',
    createdAt: '2026-10-01T10:00:00Z',
    itemSummary: `Items of ${reference}`,
    itemCount: 1,
    netCharge: outstanding,
    outstandingAmount: outstanding,
    settlementState: 'unpaid',
    invoiced: false,
    payable: true,
    ...overrides,
  };
}

const months = Array.from({ length: 12 }, (_, index) => ({
  month: `2026-${String(index + 1).padStart(2, '0')}`,
  jobs: index === 9 ? 3 : 0,
}));

function jobStats(overrides: Partial<PersonalJobStatistics> = {}): PersonalJobStatistics {
  return {
    jobs: 4,
    successfulJobs: 3,
    failedJobs: 1,
    finishedJobs: 4,
    successRate: 75,
    materialGrams: 47,
    machineSeconds: 9000,
    favouriteMachine: { name: 'Prusa MK4', jobs: 3 },
    machines: [],
    materials: [],
    jobsPerMonth: months,
    ...overrides,
  };
}

const recentJobs: PersonalRecentJob[] = [
  {
    id: jobA,
    displayId: 'J-7',
    title: 'Gearbox',
    machineName: 'Prusa MK4',
    startedAt: '2026-10-02T10:00:00Z',
    endedAt: '2026-10-02T12:00:00Z',
    status: 'successful',
    price: '4.00',
    own: true,
    billingState: 'not_on_order',
    orderReference: null,
  },
  {
    id: '0192f6f8-743e-7c77-a349-cd07c3e8c010',
    displayId: 'J-8',
    title: 'Guest bracket',
    machineName: 'Laser',
    startedAt: '2026-10-03T10:00:00Z',
    endedAt: null,
    status: 'running',
    price: null,
    own: false,
    billingState: null,
    orderReference: null,
  },
];

function serve(data: Partial<PersonalDashboard>) {
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture())),
    http.get('*/api/v1/me/dashboard', () =>
      HttpResponse.json({ person: { firstName: 'Ada', memberSince: '2025-01-01T00:00:00Z' }, ...data }),
    ),
  );
}

describe('recent orders and jobs', () => {
  it('lists orders with their payment state', async () => {
    serve({ recentOrders: [order(orderA, 'O-1', '10.00'), order(orderB, 'O-2', '0.00', { settlementState: 'paid' })] });
    renderRoute(<App />, page);
    const panel = (await screen.findByText('Recent orders')).closest('.cds--contained-list') as HTMLElement;
    expect(within(panel).getByRole('link', { name: 'O-1' })).toHaveAttribute('href', `/orders/${orderA}`);
    expect(within(panel).getByText('Unpaid')).toBeInTheDocument();
    expect(within(panel).getByText('Paid')).toBeInTheDocument();
  });

  it('lists own jobs with billing state and jobs run for others without it', async () => {
    serve({ recentJobs });
    renderRoute(<App />, page);
    const panel = (await screen.findByText('Recent jobs')).closest('.cds--contained-list') as HTMLElement;
    expect(within(panel).getByRole('link', { name: 'Gearbox' })).toBeInTheDocument();
    expect(within(panel).getByText(/€4\.00 · not on an order yet/)).toBeInTheDocument();
    expect(within(panel).getByText('Successful')).toBeInTheDocument();
    expect(within(panel).getByText(/Run for someone else · Laser/)).toBeInTheDocument();
    expect(within(panel).getByText('Running')).toBeInTheDocument();
  });
});

describe('job statistics', () => {
  const statistics = (jobs: PersonalJobStatistics) => ({
    openDaysStaffed: 0,
    openDayHours: 0,
    eventShifts: 0,
    eventShiftHours: 0,
    lastStaffedAt: null,
    memberSince: '2025-01-01T00:00:00Z',
    membership: null,
    jobs,
  });

  it('shows jobs with their outcomes, machine time per machine and material per type', async () => {
    serve({
      statistics: {
        ...statistics(
          jobStats({
            machines: [
              { name: 'Prusa MK4', machineSeconds: 7200, jobs: 3 },
              { name: 'Laser', machineSeconds: 1800, jobs: 1 },
            ],
            materials: [
              { name: 'PLA', dimension: 'mass', amount: 1200, jobs: 3 },
              { name: 'Plywood', dimension: 'area', amount: 6000, jobs: 1 },
            ],
          }),
        ),
        membership: { membership: 'supervisor', since: '2026-03-02T10:00:00Z' },
        lastStaffedAt: '2026-11-12T13:00:00Z',
      },
    });
    renderRoute(<App />, page);
    expect(await screen.findByText('Machine time')).toBeInTheDocument();
    expect(screen.getByText('2.5 h')).toBeInTheDocument();
    expect(screen.getByText('Prusa MK4').nextElementSibling).toHaveTextContent('2 h');
    expect(screen.getByRole('img', { name: '3 of 4 finished jobs came out right' })).toBeInTheDocument();
    expect(screen.getByText('Failed').nextElementSibling).toHaveTextContent('1');
    expect(screen.getByText('This month').nextElementSibling).toHaveTextContent(/^\d+$/);
    expect(screen.getByText('1.2 kg')).toBeInTheDocument();
    expect(screen.getByText('6,000 cm²')).toBeInTheDocument();
    expect(
      screen.getByText(/Used about 3 Benchys and 0.01 % of a football field worth of material/),
    ).toBeInTheDocument();
    expect(screen.getByText('Supervisor since').nextElementSibling).toHaveTextContent('Mar 2026');
    expect(screen.getByText('Last time').nextElementSibling).toHaveTextContent('12 Nov');
  });

  it('says so when not a single Benchy has been printed and nothing is recorded yet', async () => {
    serve({ statistics: statistics(jobStats({ materialGrams: 0, finishedJobs: 0, successRate: null })) });
    renderRoute(<App />, page);
    expect(await screen.findByText('Not a single Benchy yet')).toBeInTheDocument();
    expect(screen.getByText('No material recorded on your jobs yet.')).toBeInTheDocument();
    expect(screen.getByText('No machine time yet')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /came out right/ })).not.toBeInTheDocument();
  });

  it('shows the open days and shifts without the jobs of people who may not see jobs', async () => {
    serve({ statistics: { ...statistics(jobStats()), jobs: undefined, openDaysStaffed: 4, openDayHours: 16 } });
    renderRoute(<App />, page);
    const row = await screen.findByRole('region', { name: 'Your makerspace so far' });
    expect(within(row).getByText('16 hours staffed')).toBeInTheDocument();
    expect(within(row).queryByText('Machine time')).not.toBeInTheDocument();
    expect(screen.queryByText('Material used')).not.toBeInTheDocument();
  });

  it('says so when there is nothing to show', async () => {
    serve({});
    renderRoute(<App />, page);
    expect(await screen.findByText(/There is nothing to count yet/)).toBeInTheDocument();
  });

  it('offers a retry when the figures cannot load', async () => {
    serve({});
    server.use(
      http.get('*/api/v1/me/dashboard', () => HttpResponse.json({ code: 'internal', message: 'x' }, { status: 500 })),
    );
    renderRoute(<App />, page);
    expect(await screen.findByText('Unable to load your statistics')).toBeInTheDocument();
  });
});
