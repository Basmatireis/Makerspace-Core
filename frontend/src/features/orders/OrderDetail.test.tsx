import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { as, everything, finalized, ids, invoiceRequest, order, paid } from './testData';

vi.mock('@carbon/charts-react', () => ({ LineChart: () => <div />, SimpleBarChart: () => <div /> }));

const approve = [...everything, PermissionId.external_invoice_requestsapprove];
const awaitingApproval = finalized({
  activeExternalRequestId: ids.request,
  activeExternalRequestReference: 'W-2026-000001',
  activeExternalRequestState: 'submitted',
});

function serve(current: ReturnType<typeof order>, request = invoiceRequest()) {
  server.use(
    http.get(`*/api/v1/orders/${current.id}`, () => HttpResponse.json(current)),
    http.get(`*/api/v1/external-invoice-requests/${ids.request}`, () => HttpResponse.json(request)),
    http.get('*/api/v1/orders', () => HttpResponse.json({ items: [current], page: 1, pageSize: 100, total: 1 })),
    http.get('*/api/v1/organizations/:id/invoicing-requirements', () =>
      HttpResponse.json({ requirePurchaseOrderReference: false, version: 1 }),
    ),
  );
}

/** Goes on with "Next", the one button of every step. */
const next = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(await screen.findByRole('button', { name: 'Next' }, { timeout: 5000 }));

describe('order detail: payments', () => {
  it('records a card payment with terminal evidence and the current version', async () => {
    as(everything);
    serve(finalized());
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post(`*/api/v1/orders/${ids.order}/payments`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(paid({ version: 3 }));
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.click(await screen.findByRole('radio', { name: /Card/ }));
    await next(user);
    await user.type(screen.getByLabelText('Terminal or provider'), 'Terminal 1');
    await user.type(screen.getByLabelText('Reference from the slip'), 'card-123');
    expect(screen.getByText('Next records €10.00 by card.')).toBeInTheDocument();
    await next(user);
    await waitFor(() =>
      expect(body).toMatchObject({
        expectedVersion: 2,
        payment: { method: 'card', amount: '10.00', externalSource: 'Terminal 1', externalReference: 'card-123' },
      }),
    );
    expect(body?.operationKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('requires the terminal evidence for card payments', async () => {
    as(everything);
    serve(finalized());
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    let recorded = false;
    server.use(
      http.post(`*/api/v1/orders/${ids.order}/payments`, () => {
        recorded = true;
        return HttpResponse.json(paid());
      }),
    );
    await user.click(await screen.findByRole('radio', { name: /Card/ }));
    await next(user);
    await user.type(screen.getByLabelText('Terminal or provider'), 'Terminal 1');
    expect(screen.queryByText('Enter the reference from the slip')).not.toBeInTheDocument();
    await next(user);
    expect(await screen.findByText('Enter the reference from the slip')).toBeInTheDocument();
    expect(recorded).toBe(false);
  });

  it('offers the invoice as a payment choice that opens the invoice request without recording anything', async () => {
    as(everything);
    serve(finalized());
    let recorded = false;
    server.use(
      http.post(`*/api/v1/orders/${ids.order}/payments`, () => {
        recorded = true;
        return HttpResponse.json(finalized());
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.click(await screen.findByRole('radio', { name: /Invoice/ }));
    await next(user);
    expect(screen.getByText('Next opens the invoice request.')).toBeInTheDocument();
    await next(user);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(recorded).toBe(false);
  });

  it('finalizes and takes payment in one step for a draft', async () => {
    as(everything);
    serve(order());
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post(`*/api/v1/orders/${ids.order}/checkout`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(paid());
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await next(user);
    await next(user);
    expect(screen.getByText('Next records €10.00 in cash and finalizes the order.')).toBeInTheDocument();
    expect(body).toBeUndefined();
    await next(user);
    await waitFor(() =>
      expect(body).toMatchObject({ expectedVersion: 2, payments: [{ method: 'cash', amount: '10.00' }] }),
    );
  });

  it('works out the change and records a part, whose rest stays payable', async () => {
    as(everything);
    let current = order();
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.get(`*/api/v1/orders/${ids.order}`, () => HttpResponse.json(current)),
      http.post(`*/api/v1/orders/${ids.order}/checkout`, async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        current = finalized({
          version: 3,
          settledAmount: '4.00',
          outstandingAmount: '6.00',
          settlementState: 'partially_paid',
        });
        return HttpResponse.json(current);
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await next(user);
    await next(user);
    await user.type(screen.getByLabelText('Handed over (optional, €)'), '3');
    expect(screen.getByText('€7.00 missing')).toBeInTheDocument();
    await next(user);
    expect(bodies).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Pay only a part' }));
    await user.clear(screen.getByLabelText('Amount now, of €10.00'));
    await user.type(screen.getByLabelText('Amount now, of €10.00'), '4');
    await user.clear(screen.getByLabelText('Handed over (optional, €)'));
    await user.type(screen.getByLabelText('Handed over (optional, €)'), '5');
    expect(screen.getByText('€1.00')).toBeInTheDocument();
    await next(user);
    expect(await screen.findByText('Still to pay, €4.00 of €10.00 paid')).toBeInTheDocument();
    expect(bodies).toMatchObject([{ payments: [{ method: 'cash', amount: '4.00' }] }]);
    // The rest starts again at the method, and the first payment can already be printed.
    expect(screen.getByRole('radio', { name: /Cash/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Print receipt' })).toBeInTheDocument();
  });

  it('finalizes a draft for an invoice and then asks for the recipient', async () => {
    as(everything);
    let current = order();
    let body: Record<string, unknown> | undefined;
    serve(current);
    server.use(
      http.get(`*/api/v1/orders/${ids.order}`, () => HttpResponse.json(current)),
      http.post(`*/api/v1/orders/${ids.order}/checkout`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        current = finalized({ version: 3 });
        return HttpResponse.json(current);
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await next(user);
    await user.click(await screen.findByRole('radio', { name: /Invoice/ }));
    await next(user);
    await next(user);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(body).toMatchObject({ expectedVersion: 2, payments: [] });
  });

  it('keeps the same operation key when a payment is tried again', async () => {
    as(everything);
    serve(finalized());
    const keys: unknown[] = [];
    server.use(
      http.post(`*/api/v1/orders/${ids.order}/payments`, async ({ request }) => {
        keys.push(((await request.json()) as Record<string, unknown>).operationKey);
        return HttpResponse.json({ code: 'internal', message: 'Try again.' }, { status: 500 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await next(user);
    await next(user);
    expect(await screen.findByText('Not saved')).toBeInTheDocument();
    await next(user);
    await waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[0]).toBe(keys[1]);
  });

  it('ends at the receipt once everything is paid', async () => {
    as(everything);
    serve(paid());
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    expect(await screen.findByText('Paid', { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Print receipt' }));
    expect(await screen.findByRole('heading', { name: /Receipt/ })).toBeInTheDocument();
  });

  it('finalizes a draft without payment and keeps the balance payable later', async () => {
    as(everything);
    serve(order());
    let body: Record<string, unknown> | undefined;
    let checkedOut = false;
    server.use(
      http.post(`*/api/v1/orders/${ids.order}/finalize`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(finalized({ version: 3 }));
      }),
      http.post(`*/api/v1/orders/${ids.order}/checkout`, () => {
        checkedOut = true;
        return HttpResponse.json(paid());
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await next(user);
    await user.click(await screen.findByRole('radio', { name: /Pay later/ }));
    await next(user);
    expect(screen.getByText('Next finalizes the order. Prices and items freeze.')).toBeInTheDocument();
    await next(user);
    await waitFor(() => expect(body).toMatchObject({ expectedVersion: 2 }));
    expect(body).not.toHaveProperty('payments');
    expect(checkedOut).toBe(false);
  });

  it('offers only Pay later to users who cannot record payments', async () => {
    as(everything.filter((id) => id !== PermissionId.paymentsrecord));
    serve(order());
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await next(user);
    expect((await screen.findAllByRole('radio')).map((radio) => (radio as HTMLInputElement).value)).toEqual(['later']);
  });

  it('pauses payments inside the table while an invoice awaits approval', async () => {
    as(everything);
    serve(awaitingApproval);
    renderRoute(<App />, `/orders/${ids.order}`);
    await screen.findByRole('table', { name: 'Payments' });
    const section = screen.getByRole('region', { name: /^Payments/ });
    expect(within(section).getByText('Payments paused')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View invoice' })).toBeInTheDocument();
  });
});

describe('order detail: invoice approval', () => {
  it('lets an approver copy the data and mark the request as forwarded', async () => {
    as(approve);
    serve(
      awaitingApproval,
      invoiceRequest({
        itemSummary: [
          {
            id: ids.item,
            position: 1,
            kind: 'manual',
            description: 'Laser',
            quantity: '1',
            unit: 'job',
            unitPrice: '10',
            amount: '10.00',
            baseAmount: '10.00',
            change: null,
            sourceChanged: false,
            createdAt: '2026-10-06T10:00:00Z',
          },
        ],
      }),
    );
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post(`*/api/v1/external-invoice-requests/${ids.request}/forward`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(invoiceRequest({ state: 'issued' }), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.click(await screen.findByRole('button', { name: 'Copy for wiRef' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Recipient: Example institute/)).toBeInTheDocument();
    expect(within(dialog).getByText(/1\. Laser/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Mark as forwarded to wiRef' }));
    await waitFor(() => expect(body).toMatchObject({ expectedVersion: 3 }));
  });

  it('returns a request for correction only with a comment', async () => {
    as(approve);
    serve(awaitingApproval);
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post(`*/api/v1/external-invoice-requests/${ids.request}/return`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(invoiceRequest({ state: 'draft' }), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.click(await screen.findByRole('button', { name: 'Return for correction' }));
    const dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: 'Return for correction' });
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByLabelText('What has to be corrected?'), 'Fix the address');
    await user.click(submit);
    await waitFor(() => expect(body).toMatchObject({ reason: 'Fix the address', expectedVersion: 3 }));
  });

  it('shows the read-only waiting state without the approve permission', async () => {
    as(everything);
    serve(awaitingApproval);
    renderRoute(<App />, `/orders/${ids.order}`);
    expect(await screen.findByText('Waiting for approval')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy for wiRef' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return for correction' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit for approval' })).not.toBeInTheDocument();
  });

  it('shows the returned comment and lets staff submit a complete draft again', async () => {
    as(everything);
    const draftRequest = invoiceRequest({
      state: 'draft',
      events: [
        {
          id: 'e1',
          kind: 'returned',
          externalReference: '',
          reconciliationKind: '',
          reason: 'Fix the address',
          effectiveAt: '2026-10-06T10:00:00Z',
          recordedAt: '2026-10-06T10:00:00Z',
          recordedBy: { id: 'x', displayName: 'Manager' },
        },
      ],
    });
    serve(
      finalized({
        activeExternalRequestId: ids.request,
        activeExternalRequestReference: 'W-2026-000001',
        activeExternalRequestState: 'draft',
      }),
      draftRequest,
    );
    let submitted = false;
    server.use(
      http.post(`*/api/v1/external-invoice-requests/${ids.request}/submit`, () => {
        submitted = true;
        return HttpResponse.json(invoiceRequest(), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    expect((await screen.findAllByText('Returned for correction')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Fix the address').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Submit for approval' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() => expect(submitted).toBe(true));
  });

  it('says that an issued invoice makes the order paid', async () => {
    as(everything);
    serve(
      paid({
        activeExternalRequestId: ids.request,
        activeExternalRequestReference: 'W-2026-000001',
        activeExternalRequestState: 'issued',
        status: 'finalized',
      }),
      invoiceRequest({ state: 'issued' }),
    );
    renderRoute(<App />, `/orders/${ids.order}`);
    expect(await screen.findByText('Issued, the order is paid')).toBeInTheDocument();
    expect(screen.queryByText('Payments paused')).not.toBeInTheDocument();
  });

  it('does not load private recipient details without the read permission', async () => {
    as([PermissionId.ordersread]);
    let loaded = false;
    serve(awaitingApproval);
    server.use(
      http.get(`*/api/v1/external-invoice-requests/${ids.request}`, () => {
        loaded = true;
        return HttpResponse.json(invoiceRequest());
      }),
    );
    renderRoute(<App />, `/orders/${ids.order}`);
    expect(await screen.findByText(/Recipient details need the permission/)).toBeInTheDocument();
    expect(loaded).toBe(false);
  });
});

describe('order detail: cancelled invoice requests', () => {
  const second = '01995ea6-6d00-7000-8000-000000000204';
  const cancelledRequest = invoiceRequest({
    state: 'cancelled',
    supersedesRequestId: second,
    events: [
      {
        id: 'e9',
        kind: 'cancelled',
        externalReference: 'GS-77',
        reconciliationKind: 'credit_note',
        reason: 'Wrong recipient',
        effectiveAt: '2026-10-06T10:00:00Z',
        recordedAt: '2026-10-06T10:00:00Z',
        recordedBy: { id: 'x', displayName: 'Manager' },
      },
    ],
  });
  const earlierRequest = invoiceRequest({ id: second, reference: 'W-2026-000000', state: 'cancelled', events: [] });
  const afterCancellation = finalized({
    latestExternalRequestId: ids.request,
    latestExternalRequestReference: 'W-2026-000001',
    latestExternalRequestState: 'cancelled',
  });

  it('keeps the cancelled request with its reference and history, and offers a new request', async () => {
    as(everything);
    serve(afterCancellation, cancelledRequest);
    server.use(
      http.get('*/api/v1/external-invoice-requests', () =>
        HttpResponse.json({ items: [cancelledRequest, earlierRequest], page: 1, pageSize: 100, total: 2 }),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    expect((await screen.findAllByText('This request is cancelled')).length).toBeGreaterThan(0);
    expect(screen.getByText(/Cancellation reference GS-77/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /History \(1\)/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Request invoice again' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('lists earlier requests collapsed', async () => {
    as(everything);
    serve(afterCancellation, cancelledRequest);
    let query: URL | undefined;
    server.use(
      http.get('*/api/v1/external-invoice-requests', ({ request }) => {
        query = new URL(request.url);
        return HttpResponse.json({ items: [cancelledRequest, earlierRequest], page: 1, pageSize: 100, total: 2 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.click(await screen.findByRole('button', { name: 'Earlier requests (1)' }));
    expect(await screen.findByRole('button', { name: /W-2026-000000/ })).toBeInTheDocument();
    expect(query?.searchParams.get('orderId')).toBe(ids.order);
  });

  it('only shows the state without the permission to read requests', async () => {
    as([PermissionId.ordersread]);
    serve(afterCancellation);
    renderRoute(<App />, `/orders/${ids.order}`);
    expect(await screen.findByText(/Recipient details need the permission/)).toBeInTheDocument();
    expect(screen.getAllByText('Cancelled').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Request invoice again' })).not.toBeInTheDocument();
  });

  it('does not offer a new request without the permission to manage them', async () => {
    as(everything.filter((permission) => permission !== PermissionId.external_invoice_requestsmanage));
    serve(afterCancellation, cancelledRequest);
    renderRoute(<App />, `/orders/${ids.order}`);
    expect((await screen.findAllByText('This request is cancelled')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Request invoice again' })).not.toBeInTheDocument();
  });
});

describe('order detail: draft', () => {
  it('edits a custom item with exact decimals and the current version', async () => {
    as(everything);
    serve(order());
    let body: Record<string, unknown> | undefined;
    server.use(
      http.patch(`*/api/v1/orders/${ids.order}/items/${ids.item}`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(order({ version: 3 }));
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.click(await screen.findByLabelText('Edit Machine service'));
    const fields = await screen.findByRole('group', { name: 'Change Machine service' });
    await user.clear(within(fields).getByLabelText('Unit price (€)'));
    await user.type(within(fields).getByLabelText('Unit price (€)'), '2.005');
    await user.click(within(fields).getByRole('button', { name: 'Apply' }));
    await waitFor(() =>
      expect(body).toMatchObject({ kind: 'manual', unitPrice: '2.005', quantity: '1', expectedVersion: 2 }),
    );
  });

  it('removes an item only after a second click', async () => {
    as(everything);
    serve(order());
    let removed: URL | undefined;
    server.use(
      http.delete(`*/api/v1/orders/${ids.order}/items/${ids.item}`, ({ request }) => {
        removed = new URL(request.url);
        return HttpResponse.json(order({ version: 3, items: [] }));
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.click(await screen.findByText('Machine service'));
    await user.click(await screen.findByRole('button', { name: 'Remove' }));
    await user.click(screen.getByRole('button', { name: 'Keep' }));
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(removed).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Remove item' }));
    await waitFor(() => expect(removed).toBeDefined());
  });

  it('keeps write actions away from readers', async () => {
    as([PermissionId.ordersread]);
    serve(order());
    renderRoute(<App />, `/orders/${ids.order}`);
    await screen.findByRole('heading', { name: 'O-2026-000001' });
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add item' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Edit Machine/)).not.toBeInTheDocument();
  });
});

describe('order detail: header actions', () => {
  it('offers Edit customer on a draft and no overflow menu', async () => {
    as(everything);
    serve(order());
    const user = userEvent.setup();
    renderRoute(<App />, `/orders/${ids.order}`);
    await user.click(await screen.findByRole('button', { name: 'Edit customer' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More order actions' })).not.toBeInTheDocument();
    expect(screen.queryByText('Cancel draft')).not.toBeInTheDocument();
  });

  it('keeps finalized orders to their primary action without Edit customer or a menu', async () => {
    as(everything);
    serve(finalized());
    renderRoute(<App />, `/orders/${ids.order}`);
    expect(await screen.findByRole('button', { name: 'Next' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit customer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More order actions' })).not.toBeInTheDocument();
  });

  it('hides Edit customer without orders.write', async () => {
    as([PermissionId.ordersread]);
    serve(order());
    renderRoute(<App />, `/orders/${ids.order}`);
    expect(await screen.findByRole('heading', { name: order().reference, level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit customer' })).not.toBeInTheDocument();
  });
});
