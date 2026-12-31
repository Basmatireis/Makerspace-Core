import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PersonalBalance, PersonalDashboard, PersonalOrder } from '../../api/generated/models';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const orderA = '0192f6f8-743e-7c77-a349-cd07c3e8c001';
const orderB = '0192f6f8-743e-7c77-a349-cd07c3e8c002';
const jobA = '0192f6f8-743e-7c77-a349-cd07c3e8c003';
const newOrder = '0192f6f8-743e-7c77-a349-cd07c3e8c004';
const periodId = '0192f6f8-743e-7c77-a349-cd07c3e8c005';
const openDayId = '0192f6f8-743e-7c77-a349-cd07c3e8c006';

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

const balance: PersonalBalance = {
  unpaidOrders: [order(orderA, 'O-1', '10.00'), order(orderB, 'O-2', '5.50')],
  unbilledJobs: [
    {
      id: jobA,
      displayId: 'J-7',
      title: 'Gearbox',
      machineName: 'Prusa MK4',
      startedAt: '2026-10-02T10:00:00Z',
      price: '4.00',
    },
  ],
  unpaidOrdersTotal: '15.50',
  unbilledJobsTotal: '4.00',
  total: '19.50',
};

const emptyBalance: PersonalBalance = {
  unpaidOrders: [],
  unbilledJobs: [],
  unpaidOrdersTotal: '0.00',
  unbilledJobsTotal: '0.00',
  total: '0.00',
};

const payers = [PermissionId.ordersread, PermissionId.paymentsread, PermissionId.paymentsrecord];
const jobPayers = [...payers, PermissionId.orderswrite, PermissionId.ordersfinalize];

function serve(data: Partial<PersonalDashboard>, permissions: PermissionId[]) {
  const state = { loads: 0, data };
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/me/dashboard', () => {
      state.loads += 1;
      return HttpResponse.json({ person: { firstName: 'Ada', memberSince: '2025-01-01T00:00:00Z' }, ...state.data });
    }),
    http.get('*/api/v1/laborordnung/status/me', () => HttpResponse.json({}, { status: 404 })),
    http.get('*/api/v1/public/open-days', () => HttpResponse.json({ items: [] })),
  );
  return state;
}

async function openPayDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Pay now' }));
  return screen.findByRole('dialog');
}

describe('dashboard balance', () => {
  it('shows what the sum is made of, and the Pay now button at the bottom of the tile', async () => {
    serve({ balance }, jobPayers);
    renderRoute(<App />, '/dashboard');
    const tile = (await screen.findByText('Open balance')).closest('.cds--tile') as HTMLElement;
    expect(within(tile).getByText('€19.50')).toBeInTheDocument();
    expect(within(tile).getByText('2 unpaid orders')).toBeInTheDocument();
    expect(within(tile).getByText('€15.50')).toBeInTheDocument();
    expect(within(tile).getByText('1 job not on an order')).toBeInTheDocument();
    expect(within(tile).getByText('€4.00')).toBeInTheDocument();
    const button = within(tile).getByRole('button', { name: 'Pay now' });
    expect(tile.lastElementChild).toContainElement(button);
  });

  it('is shown at 0.00 without a pay button', async () => {
    serve({ balance: emptyBalance }, jobPayers);
    renderRoute(<App />, '/dashboard');
    const tile = (await screen.findByText('Open balance')).closest('.cds--tile') as HTMLElement;
    expect(within(tile).getAllByText('€0.00')).toHaveLength(1);
    expect(within(tile).getByText(/Nothing to pay/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pay now' })).not.toBeInTheDocument();
  });

  it('is absent without orders.read', async () => {
    serve({}, [PermissionId.machine_jobsread]);
    renderRoute(<App />, '/dashboard');
    expect(await screen.findByRole('heading', { name: /Ada$/ })).toBeInTheDocument();
    expect(screen.queryByText('Open balance')).not.toBeInTheDocument();
  });

  it('shows the balance but no pay button without payments.record', async () => {
    serve({ balance }, [PermissionId.ordersread, PermissionId.paymentsread]);
    renderRoute(<App />, '/dashboard');
    expect(await screen.findByText('Open balance')).toBeInTheDocument();
    expect(screen.getByText('€19.50')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pay now' })).not.toBeInTheDocument();
  });

  it('lists jobs but cannot tick them without orders.write and orders.finalize, and explains why', async () => {
    serve({ balance }, payers);
    const user = userEvent.setup();
    renderRoute(<App />, '/dashboard');
    const dialog = await openPayDialog(user);
    const job = within(dialog).getByRole('checkbox', { name: /J-7/ });
    expect(job).toBeDisabled();
    expect(job).not.toBeChecked();
    expect(
      within(dialog).getByText(/Jobs can only be paid by someone who may create and finalize orders/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Pay €15.50' })).toBeEnabled();
  });
});

describe('pay dialog', () => {
  it('submits the selected draft as an existing order at its full outstanding amount', async () => {
    serve(
      {
        balance: {
          ...emptyBalance,
          unpaidOrders: [order(orderA, 'O-1', '14.00', { status: 'draft', itemCount: 2 })],
          unpaidOrdersTotal: '14.00',
          total: '14.00',
        },
      },
      [...payers, PermissionId.ordersfinalize],
    );
    let body: unknown;
    server.use(
      http.post('*/api/v1/me/payments', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ total: '14.00', createdOrderId: null, orders: [] }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/dashboard');
    const dialog = await openPayDialog(user);
    expect(within(dialog).getByRole('checkbox', { name: /O-1.*Draft/ })).toBeChecked();
    expect(within(dialog).getByText('Payment finalizes the selected draft orders.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Pay €14.00' }));
    await waitFor(() =>
      expect(body).toMatchObject({
        orderIds: [orderA],
        jobIds: [],
        expectedTotal: '14.00',
        payments: [{ method: 'cash', amount: '14.00' }],
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('starts with everything ticked and pays orders and jobs in one request', async () => {
    const state = serve({ balance }, jobPayers);
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post('*/api/v1/me/payments', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        state.data = { balance: emptyBalance };
        return HttpResponse.json(
          {
            total: '19.50',
            createdOrderId: newOrder,
            orders: [
              { orderId: orderA, reference: 'O-1', amount: '10.00' },
              { orderId: orderB, reference: 'O-2', amount: '5.50' },
              { orderId: newOrder, reference: 'O-3', amount: '4.00' },
            ],
          },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/dashboard');
    const dialog = await openPayDialog(user);
    for (const name of [/O-1/, /O-2/, /J-7/]) expect(within(dialog).getByRole('checkbox', { name })).toBeChecked();
    expect(within(dialog).getByText('Recorded under your name')).toBeInTheDocument();
    expect(within(dialog).getByText(/put on a new order for you/)).toBeInTheDocument();
    const loads = state.loads;
    await user.click(within(dialog).getByRole('button', { name: 'Pay €19.50' }));
    await waitFor(() =>
      expect(body).toMatchObject({
        orderIds: [orderA, orderB],
        jobIds: [jobA],
        expectedTotal: '19.50',
        payments: [{ method: 'cash', amount: '19.50' }],
      }),
    );
    expect(body?.operationKey).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(state.loads).toBeGreaterThan(loads));
    expect(await screen.findByText(/Nothing to pay/)).toBeInTheDocument();
  });

  it('pays a subset after unticking, with the amount following the selection', async () => {
    serve({ balance }, jobPayers);
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post('*/api/v1/me/payments', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ total: '10.00', createdOrderId: null, orders: [] }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/dashboard');
    const dialog = await openPayDialog(user);
    await user.click(within(dialog).getByRole('checkbox', { name: /O-2/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /J-7/ }));
    expect(within(dialog).getByRole('checkbox', { name: /Everything/ })).toBePartiallyChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Pay €10.00' }));
    await waitFor(() =>
      expect(body).toMatchObject({
        orderIds: [orderA],
        jobIds: [],
        expectedTotal: '10.00',
        payments: [{ method: 'cash', amount: '10.00' }],
      }),
    );
  });

  it('cannot pay with nothing selected', async () => {
    serve({ balance }, jobPayers);
    const user = userEvent.setup();
    renderRoute(<App />, '/dashboard');
    const dialog = await openPayDialog(user);
    await user.click(within(dialog).getByRole('checkbox', { name: /Everything/ }));
    expect(within(dialog).getByRole('button', { name: 'Select something to pay' })).toBeDisabled();
  });

  it('shows the message and refetches when the balance changed meanwhile', async () => {
    const state = serve({ balance }, jobPayers);
    server.use(
      http.post('*/api/v1/me/payments', () => {
        state.data = {
          balance: {
            ...balance,
            unpaidOrders: [order(orderA, 'O-1', '10.00')],
            unpaidOrdersTotal: '10.00',
            total: '14.00',
          },
        };
        return HttpResponse.json({ code: 'payment_total_changed', message: 'The total changed.' }, { status: 409 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/dashboard');
    const dialog = await openPayDialog(user);
    const loads = state.loads;
    await user.click(within(dialog).getByRole('button', { name: 'Pay €19.50' }));
    expect(await within(dialog).findByText(/Your open balance changed while this dialog was open/)).toBeInTheDocument();
    await waitFor(() => expect(state.loads).toBeGreaterThan(loads));
    // O-2 is gone from the list; the remaining selection and the amount are updated.
    await waitFor(() => expect(within(dialog).queryByRole('checkbox', { name: /O-2/ })).not.toBeInTheDocument());
    expect(await within(dialog).findByRole('button', { name: 'Pay €14.00' })).toBeEnabled();
  });

  it('shows the server message for other refusals', async () => {
    serve({ balance }, jobPayers);
    server.use(
      http.post('*/api/v1/me/payments', () =>
        HttpResponse.json({ code: 'payment_total_mismatch', message: 'The payments do not add up.' }, { status: 422 }),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/dashboard');
    const dialog = await openPayDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Pay €19.50' }));
    expect(await within(dialog).findByText('The payments do not add up.')).toBeInTheDocument();
  });

  it('requires the terminal evidence for a card payment', async () => {
    serve({ balance }, jobPayers);
    const user = userEvent.setup();
    renderRoute(<App />, '/dashboard');
    const dialog = await openPayDialog(user);
    await user.click(within(dialog).getByRole('radio', { name: /Card/ }));
    expect(within(dialog).getByRole('button', { name: 'Pay €19.50' })).toBeDisabled();
    expect(within(dialog).getByText('Enter the reference from the terminal slip')).toBeInTheDocument();
  });
});

describe('what the dashboard leaves out', () => {
  it('shows no statistics, recent jobs or recent orders', async () => {
    serve({ balance, recentOrders: [order(orderA, 'O-1', '10.00')], recentJobs: [] }, jobPayers);
    renderRoute(<App />, '/dashboard');
    expect(await screen.findByText('Open balance')).toBeInTheDocument();
    expect(screen.queryByText('Recent orders')).not.toBeInTheDocument();
    expect(screen.queryByText('Recent jobs')).not.toBeInTheDocument();
    expect(screen.queryByText('Machine time')).not.toBeInTheDocument();
  });
});

describe('open day deep links', () => {
  it('links the next open day to its period', async () => {
    serve(
      {
        staffing: {
          kind: 'supervisor',
          semester: { periodId, name: 'Autumn', startsOn: '2026-10-01', endsOn: '2027-01-31', signUpBy: '2027-01-31' },
          minimum: 2,
          minimumSource: 'membership',
          traineeThreshold: 3,
          warningWindowDays: 14,
          staffed: 1,
          booked: 0,
          staffedAsTrainee: 0,
          status: 'missing',
          missing: 1,
          nextOpenPlace: null,
          nextOpenDay: null,
        },
        comingUp: [
          {
            kind: 'open_day',
            id: openDayId,
            openDayId,
            periodId,
            title: 'Open day · Autumn',
            startsAt: new Date(Date.now() + 30 * 3_600_000).toISOString(),
            endsAt: new Date(Date.now() + 34 * 3_600_000).toISOString(),
          },
        ],
      },
      [PermissionId.open_daysread],
    );
    renderRoute(<App />, '/dashboard');
    expect(await screen.findByText('Signed up as supervisor')).toBeInTheDocument();
    const nextUp = document.querySelector('[data-guide="dashboard-next-up"]') as HTMLElement;
    expect(within(nextUp).getByRole('link', { name: 'Open day' })).toHaveAttribute(
      'href',
      `/open-days/${periodId}/days/${openDayId}`,
    );
  });
});
