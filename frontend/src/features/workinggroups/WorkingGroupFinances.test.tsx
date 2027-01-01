import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkingGroupPurchase } from '../../api/generated/models';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import {
  budget,
  form,
  grace,
  groupSummary,
  menuButton,
  period,
  periodId,
  pid,
  printId,
  project,
  purchase,
  woodId,
} from './financeTestFixtures';

const requestId = '0192f6f8-743e-7c77-a349-cd07c3e8b001';

const invoice = {
  id: pid(41),
  text: 'Item 1',
  date: '2026-03-02',
  amount: '18.40',
  original: 'digital' as const,
  hasFile: false,
  purchaseIds: [pid(1)],
};
const signedForm = (n: number) =>
  form(n, {
    waitingFor: undefined,
    hasSignedFile: true,
    canSend: true,
    signatures: [{ signer: 'Ada Lovelace', issuer: 'A-Trust', intact: true, qualified: true }],
    version: 6,
  });

interface Served {
  bodies: Record<string, unknown[]>;
  headers: Record<string, Headers[]>;
}

function serve(
  permissions: PermissionId[],
  options: { member?: boolean; purchases?: WorkingGroupPurchase[]; truncated?: boolean } = {},
): Served {
  const served: Served = { bodies: {}, headers: {} };
  const record = async (name: string, request: Request, json = true) => {
    (served.headers[name] ??= []).push(request.headers);
    (served.bodies[name] ??= []).push(json ? await request.json() : await request.arrayBuffer());
  };
  const groups = [
    groupSummary(printId, 'Printing', options.member ?? true),
    groupSummary(woodId, 'Woodworking', false),
  ];
  const purchases = options.purchases ?? [];
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/working-groups', () => HttpResponse.json({ items: groups })),
    http.get('*/api/v1/working-group-tickets', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/working-group-todos', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/working-group-budget-periods', () => HttpResponse.json({ items: [period] })),
    http.get('*/api/v1/working-group-budget', () => HttpResponse.json(budget)),
    http.get('*/api/v1/working-group-purchases', () =>
      HttpResponse.json({ items: purchases, truncated: options.truncated }),
    ),
    http.get('*/api/v1/working-group-bookings', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/working-group-purchase-orders', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/working-group-finance-rules', () =>
      HttpResponse.json({
        projectThreshold: '100.00',
        offersThreshold: '500.00',
        projectRequests: [{ id: requestId, number: 'P-1', label: 'Workshop' }],
        version: 1,
      }),
    ),
    http.get('*/api/v1/working-group-projects', () =>
      HttpResponse.json({ items: [project(70, { status: 'running', wirefNumber: 'PA 1201' })] }),
    ),
    http.post('*/api/v1/working-group-purchases', async ({ request }) => {
      await record('create', request);
      return HttpResponse.json({ items: [purchase(99)] });
    }),
    ...(['approve', 'decline', 'return', 'arrived', 'refunded'] as const).map((action) =>
      http.post(`*/api/v1/working-group-purchases/:id/${action}`, async ({ request }) => {
        await record(action, request);
        return HttpResponse.json(purchase(1));
      }),
    ),
    http.patch('*/api/v1/working-group-purchases/:id', async ({ request }) => {
      await record('update', request);
      return HttpResponse.json(purchase(1));
    }),
    http.post('*/api/v1/working-group-forms', async ({ request }) => {
      await record('invoice', request);
      return HttpResponse.json(form(40, { invoices: [invoice] }));
    }),
    http.put('*/api/v1/working-group-forms/:id/invoices/:invoiceId/file', async ({ request }) => {
      await record('invoiceFile', request, false);
      return HttpResponse.json(form(40, { invoices: [{ ...invoice, hasFile: true }] }));
    }),
    http.get('*/api/v1/working-group-forms/:id/pdf', () => new HttpResponse('%PDF-1.7')),
    http.put('*/api/v1/working-group-forms/:id/signed', async ({ request, params }) => {
      await record('signed', request, false);
      return HttpResponse.json(signedForm(Number(String(params.id).slice(-3))));
    }),
    ...(['send', 'done', 'returned', 'declined'] as const).map((action) =>
      http.post(`*/api/v1/working-group-forms/:id/${action}`, async ({ request }) => {
        await record(action, request);
        return HttpResponse.json(form(40, { status: 'sent' }));
      }),
    ),
    http.post('*/api/v1/working-group-purchase-orders', async ({ request }) => {
      await record('order', request);
      return HttpResponse.json({});
    }),
    http.post('*/api/v1/working-group-bookings', async ({ request }) => {
      await record('book', request);
      return HttpResponse.json({});
    }),
    http.put('*/api/v1/working-group-purchases/:id/attachment', async ({ request }) => {
      await record('attach', request, false);
      return HttpResponse.json(purchase(1));
    }),
    http.post('*/api/v1/working-group-purchases/:id/redact', async ({ request }) => {
      await record('redact', request);
      return HttpResponse.json(purchase(1));
    }),
    http.put('*/api/v1/working-group-budget-periods/:id/shares/:groupId', async ({ request }) => {
      await record('share', request);
      return HttpResponse.json(budget.groups[0]);
    }),
  );
  return served;
}

const member = [PermissionId.working_groupsread];
const financeManager = [PermissionId.working_groupsread, PermissionId.working_group_financesmanage];

beforeEach(() => {
  vi.mocked(window.matchMedia).mockImplementation((query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
});

const rowOf = (item: RegExp) => screen.findByRole('button', { name: new RegExp(`^€.*${item.source}`) });

describe('working group purchases', () => {
  it('shows a member only their own group and no Budget navigation', async () => {
    serve(member, { purchases: [purchase(1)] });
    renderRoute(<App />, '/working-groups/spending');

    expect(await screen.findByRole('heading', { name: 'Projects & purchases' })).toBeInTheDocument();
    expect((await screen.findAllByRole('tab')).map((tab) => tab.textContent)).toEqual(['Printing']);
    expect(await rowOf(/Item 1/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Projects & purchases' }).length).toBeGreaterThan(0);
    expect(screen.queryAllByRole('link', { name: 'Budget' })).toHaveLength(0);
    expect(screen.getByRole('region', { name: 'Budget' })).toHaveTextContent('€320.00');
  });

  it('offers the page to every reader and tells a non-member what it is for', async () => {
    serve(member, { member: false });
    renderRoute(<App />, '/working-groups/spending');

    expect(
      await screen.findByText('Projects and purchases are for the members of a working group.'),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Projects & purchases' }).length).toBeGreaterThan(0);
    expect(screen.queryAllByRole('link', { name: 'Budget' })).toHaveLength(0);
  });

  it('shows finance managers the All groups tab and the Budget navigation', async () => {
    serve(financeManager, { member: false });
    renderRoute(<App />, '/working-groups/spending');

    expect((await screen.findAllByRole('tab')).map((tab) => tab.textContent)).toEqual([
      'All groups',
      'Printing',
      'Woodworking',
    ]);
    expect(await screen.findAllByRole('link', { name: 'Budget' })).not.toHaveLength(0);
  });

  it('asks for several items below the project threshold as purchases', async () => {
    const user = userEvent.setup();
    const served = serve(member);
    renderRoute(<App />, '/working-groups/spending');

    await user.click(await screen.findByRole('button', { name: 'New request' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Item'), 'Nozzles');
    await user.clear(within(dialog).getByLabelText('Amount'));
    await user.type(within(dialog).getByLabelText('Amount'), '3');
    await user.type(within(dialog).getByLabelText('Price each'), '12,5');
    expect(within(dialog).getByText('Estimated total')).toHaveTextContent('€37.50');
    await user.click(within(dialog).getByRole('radio', { name: /I pay and get the money back/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Ask for it' }));

    await waitFor(() => expect(served.bodies.create).toHaveLength(1));
    expect(served.bodies.create[0]).toEqual({
      groupId: printId,
      how: 'self',
      items: [{ item: 'Nozzles', quantity: 3, unitPrice: '12.50' }],
    });
  });

  it('turns a request whose sum reaches €100 into a project with its items as the cost plan', async () => {
    const user = userEvent.setup();
    const served = serve(member);
    server.use(
      http.post('*/api/v1/working-group-projects', async ({ request }) => {
        (served.bodies.project ??= []).push(await request.json());
        return HttpResponse.json(project(5));
      }),
      http.post('*/api/v1/working-group-projects/:id/items', async ({ request }) => {
        (served.bodies.item ??= []).push(await request.json());
        return HttpResponse.json(project(5));
      }),
      http.get('*/api/v1/working-group-projects/:id', () => HttpResponse.json(project(5))),
    );
    renderRoute(<App />, '/working-groups/spending');

    await user.click(await screen.findByRole('button', { name: 'New request' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Item'), 'Nozzles');
    await user.type(within(dialog).getByLabelText('Price each'), '60');
    expect(within(dialog).getByLabelText('Belongs to')).toHaveDisplayValue('No project');
    await user.click(within(dialog).getByRole('button', { name: 'Add another item' }));
    await user.type(within(dialog).getAllByLabelText('Item')[1], 'Belts');
    await user.type(within(dialog).getAllByLabelText('Price each')[1], '40');

    expect(within(dialog).getByText('From €100.00 on HTU wants a project.')).toBeInTheDocument();
    expect(within(dialog).queryByText(/three offers/)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Start the project' }));
    expect(within(dialog).getByText('Enter a name.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Name of the project'), 'Spare parts');
    await user.click(within(dialog).getByRole('button', { name: 'Start the project' }));

    await waitFor(() => expect(served.bodies.item).toHaveLength(2));
    expect(served.bodies.project).toEqual([
      expect.objectContaining({
        groupId: printId,
        title: 'Spare parts',
        budgetSource: 'group',
        budgetGroupId: printId,
      }),
    ]);
    expect(served.bodies.item).toEqual([
      { text: 'Nozzles', quantity: 1, unitPrice: '60.00' },
      { text: 'Belts', quantity: 1, unitPrice: '40.00' },
    ]);
    expect(served.bodies.create).toBeUndefined();
    expect(await screen.findByRole('heading', { name: 'Project 5' })).toBeInTheDocument();
  });

  it('asks for three offers only where a single piece costs €500', async () => {
    const user = userEvent.setup();
    serve(member);
    renderRoute(<App />, '/working-groups/spending');

    await user.click(await screen.findByRole('button', { name: 'New request' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Item'), 'Spool');
    await user.clear(within(dialog).getByLabelText('Amount'));
    await user.type(within(dialog).getByLabelText('Amount'), '40');
    await user.type(within(dialog).getByLabelText('Price each'), '15');
    expect(within(dialog).getByText('Estimated total')).toHaveTextContent('€600.00');
    expect(within(dialog).queryByText(/three offers/)).not.toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText('Price each'));
    await user.type(within(dialog).getByLabelText('Price each'), '500');
    expect(within(dialog).getByText(/“Spool” needs three offers/)).toBeInTheDocument();
  });

  it('buys for a running project from its row, whatever the sum', async () => {
    const user = userEvent.setup();
    const served = serve(member);
    renderRoute(<App />, '/working-groups/spending');

    await user.click(await screen.findByRole('button', { name: 'Show the purchases of Project 70' }));
    await user.click(await screen.findByRole('button', { name: 'Buy something for this project' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Belongs to')).toHaveDisplayValue('Project 70');
    await user.type(within(dialog).getByLabelText('Item'), 'Lens');
    await user.type(within(dialog).getByLabelText('Price each'), '120');
    expect(within(dialog).getByText('Covered by the project.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Ask for it' }));
    await waitFor(() =>
      expect(served.bodies.create).toEqual([
        { how: 'self', projectId: pid(70), items: [{ item: 'Lens', quantity: 1, unitPrice: '120.00' }] },
      ]),
    );
  });

  it.each(['purchases', 'projects'])('opens the shared page from an old link to %s', async (page) => {
    serve(member, { purchases: [purchase(1)] });
    renderRoute(<App />, `/working-groups/${page}?item=${pid(1)}`);
    expect(await screen.findByRole('heading', { name: 'Projects & purchases' })).toBeInTheDocument();
    expect(await rowOf(/Item 1/)).toHaveAttribute('aria-pressed', 'true');
  });

  it('offers no purchase request to a finance manager who is in no group', async () => {
    serve(financeManager, { member: false });
    renderRoute(<App />, '/working-groups/spending');

    expect(await screen.findByText('Only members of a working group can ask for something.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New request' })).not.toBeInTheDocument();
  });

  it('offers a member only their own groups and names a single one as the label', async () => {
    const user = userEvent.setup();
    serve(member);
    server.use(
      http.get('*/api/v1/working-groups', () =>
        HttpResponse.json({
          items: [groupSummary(printId, 'Printing', true), groupSummary(woodId, 'Woodworking', false)],
        }),
      ),
    );
    renderRoute(<App />, '/working-groups/spending');

    await user.click(await screen.findByRole('button', { name: 'New request' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Working group')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Printing')).toBeInTheDocument();
    expect(within(dialog).queryByText('Woodworking')).not.toBeInTheDocument();
  });

  it('offers a dropdown with the own groups only when a member is in several', async () => {
    const user = userEvent.setup();
    serve(financeManager);
    server.use(
      http.get('*/api/v1/working-groups', () =>
        HttpResponse.json({
          items: [
            groupSummary(printId, 'Printing', true),
            groupSummary(woodId, 'Woodworking', false),
            groupSummary(pid(7), 'Textiles', true),
          ],
        }),
      ),
    );
    renderRoute(<App />, '/working-groups/spending?group=all');

    await user.click(await screen.findByRole('button', { name: 'New request' }));
    const select = await screen.findByLabelText('Working group');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Printing', 'Textiles']);
  });

  it('says that only members may request when the server refuses the batch', async () => {
    const user = userEvent.setup();
    serve(member);
    server.use(
      http.post('*/api/v1/working-group-purchases', () =>
        HttpResponse.json({ code: 'forbidden', message: 'no' }, { status: 403 }),
      ),
    );
    renderRoute(<App />, '/working-groups/spending');

    await user.click(await screen.findByRole('button', { name: 'New request' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Item'), 'Nozzles');
    await user.type(within(dialog).getByLabelText('Price each'), '5');
    await user.click(within(dialog).getByRole('button', { name: 'Ask for it' }));

    expect(await within(dialog).findByText(/Only members of this working group can do this/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Check the fields/)).not.toBeInTheDocument();
  });

  it('says that a planned purchase waits for its project to run', async () => {
    const user = userEvent.setup();
    serve(member, { purchases: [purchase(1, { status: 'planned' })] });
    renderRoute(<App />, '/working-groups/spending');

    await user.click(await rowOf(/Item 1/));
    expect(await screen.findByText('Part of a project. It is approved together with the project.')).toBeInTheDocument();
    expect(screen.queryByText('Declined.')).not.toBeInTheDocument();
  });

  it('approves from the row and declines from the panel with a reason', async () => {
    const user = userEvent.setup();
    const served = serve(financeManager, {
      purchases: [purchase(1, { canApprove: true, canDecline: true, canDelete: true })],
    });
    renderRoute(<App />, '/working-groups/spending?group=all');

    await rowOf(/Item 1/);
    await user.click(screen.getByRole('button', { name: /^Approve/ }));
    await waitFor(() => expect(served.bodies.approve).toEqual([{ expectedVersion: 3 }]));

    await user.click(await rowOf(/Item 1/));
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Reason'), 'Too expensive');
    await user.click(within(dialog).getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(served.bodies.decline).toEqual([{ expectedVersion: 3, reason: 'Too expensive' }]));
  });

  it('shows no actions without flags and asks for a project where one is needed', async () => {
    const user = userEvent.setup();
    serve(financeManager, {
      purchases: [purchase(1), purchase(2, { needsProject: true, canEdit: true, estimatedTotal: '900.00' })],
    });
    renderRoute(<App />, '/working-groups/spending?group=all');

    await user.click(await rowOf(/Item 1/));
    expect(await screen.findByText('Management decides.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Approve/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Decline' })).not.toBeInTheDocument();

    await user.click(await rowOf(/Item 2/));
    expect(await screen.findByText('HTU wants a project request for this amount first.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Approve/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Make it a project/ })).not.toHaveLength(0);
  });

  it('shows why a purchase was declined and lets the requester change it and ask again', async () => {
    const user = userEvent.setup();
    const served = serve(member, {
      purchases: [
        purchase(1, { status: 'declined', declineReason: 'We have twelve of them.', canEdit: true, canDelete: true }),
      ],
    });
    renderRoute(<App />, '/working-groups/spending');

    await user.click(await rowOf(/Item 1/));
    expect(await screen.findByText('We have twelve of them.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /^Change and ask again/ })[0]);
    const dialog = await screen.findByRole('dialog');
    const amount = within(dialog).getByLabelText('Amount');
    await user.clear(amount);
    await user.type(amount, '1');
    await user.click(within(dialog).getByRole('button', { name: 'Ask again' }));
    await waitFor(() => expect(served.bodies.update).toHaveLength(1));
    expect(served.bodies.update[0]).toMatchObject({ expectedVersion: 3, quantity: 1 });
  });

  const openInvoice = async (user: ReturnType<typeof userEvent.setup>) => {
    await rowOf(/Item 1/);
    await user.click(screen.getByRole('button', { name: /^Hand in the invoice/ }));
    return screen.findByRole('dialog');
  };

  it('hands in a digital invoice: the form first, then the file with its encoded name', async () => {
    const user = userEvent.setup();
    const served = serve(member, {
      purchases: [purchase(1, { how: 'self', status: 'approved', canHandInReceipt: true })],
    });
    renderRoute(<App />, '/working-groups/spending');

    const dialog = await openInvoice(user);
    await user.click(within(dialog).getByRole('radio', { name: 'By mail or as a PDF' }));
    await user.upload(
      within(dialog).getByLabelText('Invoice', { selector: 'input' }),
      new File(['invoice'], 'Rechnung März.pdf', { type: 'application/pdf' }),
    );
    // The estimate is filled in with the file.
    const amount = within(dialog).getByLabelText('Amount on the invoice');
    expect(amount).toHaveValue('20,00');
    await user.clear(amount);
    await user.type(amount, '18,40');
    await user.type(within(dialog).getByLabelText('Date on the invoice'), '02.03.2026');
    await user.tab();
    await user.type(within(dialog).getByLabelText('IBAN of Ada Lovelace'), 'AT61 1904 3002 3457 3201');
    await user.click(within(dialog).getByRole('button', { name: 'Hand in' }));

    await waitFor(() => expect(served.headers.invoiceFile).toHaveLength(1));
    expect(served.bodies.invoice).toEqual([
      {
        purchaseIds: [pid(1)],
        invoiceDate: '2026-03-02',
        amount: '18.40',
        original: 'digital',
        pay: 'refund',
        iban: 'AT61 1904 3002 3457 3201',
      },
    ]);
    expect(served.headers.invoiceFile[0].get('x-file-name')).toBe('Rechnung%20M%C3%A4rz.pdf');
  });

  it('needs the file of a digital invoice, but not of a paper one', async () => {
    const user = userEvent.setup();
    const served = serve(member, {
      purchases: [purchase(1, { how: 'direct', status: 'approved', canHandInReceipt: true })],
    });
    renderRoute(<App />, '/working-groups/spending');

    const dialog = await openInvoice(user);
    await user.click(within(dialog).getByRole('button', { name: 'Hand in' }));
    expect(await within(dialog).findByText('Choose how you got it.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('radio', { name: 'By mail or as a PDF' }));
    await user.type(within(dialog).getByLabelText('Amount on the invoice'), '20');
    await user.type(within(dialog).getByLabelText('Date on the invoice'), '02.03.2026');
    await user.tab();
    await user.type(within(dialog).getByLabelText('Company'), 'Reichelt');
    await user.type(within(dialog).getByLabelText('IBAN on the invoice'), 'DE89 3704 0044 0532 0130 00');
    await user.click(within(dialog).getByRole('button', { name: 'Hand in' }));
    expect(await within(dialog).findByText('Upload the invoice.')).toBeInTheDocument();
    expect(served.bodies.invoice).toBeUndefined();

    await user.click(within(dialog).getByRole('radio', { name: 'On paper' }));
    await user.click(within(dialog).getByRole('button', { name: 'Hand in' }));
    await waitFor(() => expect(served.bodies.invoice).toHaveLength(1));
    expect(served.bodies.invoice[0]).toMatchObject({ original: 'paper', pay: 'supplier', payeeName: 'Reichelt' });
    expect(served.bodies.invoiceFile).toBeUndefined();
  });

  it('refuses an invoice that is not a PDF or an image', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const served = serve(member, {
      purchases: [purchase(1, { how: 'self', status: 'approved', canHandInReceipt: true })],
    });
    renderRoute(<App />, '/working-groups/spending');

    const dialog = await openInvoice(user);
    await user.click(within(dialog).getByRole('radio', { name: 'By mail or as a PDF' }));
    await user.upload(
      within(dialog).getByLabelText('Invoice', { selector: 'input' }),
      new File(['x'], 'notes.txt', { type: 'text/plain' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Hand in' }));

    expect(await within(dialog).findByText(/Only PDF or images/)).toBeInTheDocument();
    expect(served.bodies.invoice).toBeUndefined();
  });

  const toSign = (n: number) =>
    purchase(n, {
      how: 'self',
      status: 'bought',
      form: form(n + 40, { title: `Item ${n}`, canSign: true, canSend: true }),
    });

  it('says that the offers go along with the invoice', async () => {
    const user = userEvent.setup();
    const withOffers = purchase(1, {
      status: 'bought',
      form: { ...signedForm(40), invoices: [invoice], offerFiles: 3 },
    });
    serve(financeManager, { purchases: [withOffers] });
    renderRoute(<App />, '/working-groups/spending?group=all');

    await rowOf(/Item 1/);
    await user.click(screen.getAllByRole('button', { name: /^Send.*Item 1/ })[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/the files of the invoices and the offers/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('radio', { name: 'On paper' }));
    expect(within(dialog).getByText(/and the offers\. You find the offers in the cost plan/)).toBeInTheDocument();
  });

  it('signs a form outside of the app and sends it only after the upload', async () => {
    const user = userEvent.setup();
    URL.createObjectURL = vi.fn(() => 'blob:form');
    URL.revokeObjectURL = vi.fn();
    const served = serve(financeManager, { purchases: [toSign(1)] });
    renderRoute(<App />, '/working-groups/spending?group=all');

    await rowOf(/Item 1/);
    await user.click(screen.getByRole('button', { name: 'Sign: Item 1' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Send to HTU' }));
    expect(await within(dialog).findByText('Upload the signed file first.')).toBeInTheDocument();
    expect(served.bodies.send).toBeUndefined();

    await user.upload(
      within(dialog).getByLabelText('Signed file'),
      new File(['%PDF-1.7'], 'signed.pdf', { type: 'application/pdf' }),
    );
    expect(await within(dialog).findByText('Signature found.')).toBeInTheDocument();
    expect(served.headers.signed[0].get('x-expected-version')).toBe('5');
    await user.click(within(dialog).getByRole('button', { name: 'Send to HTU' }));
    await waitFor(() => expect(served.bodies.send).toEqual([{ expectedVersion: 6, onPaper: false }]));
  });

  it('asks for the cost centre manager before the first form is signed', async () => {
    const user = userEvent.setup();
    serve(financeManager, { purchases: [toSign(1)] });
    const saved: unknown[] = [];
    const rules = () => ({
      projectThreshold: '100.00',
      offersThreshold: '500.00',
      projectRequests: [],
      request: {
        unitKind: 'referat',
        unitName: 'Makerspace',
        place: 'Graz',
        awarenessEmail: '',
        responsiblePerson: saved.length > 0 ? { personId: requestId, displayName: 'Kim Example' } : null,
      },
      version: 3,
    });
    server.use(
      http.get('*/api/v1/working-group-finance-rules', () => HttpResponse.json(rules())),
      http.put('*/api/v1/working-group-finance-rules', async ({ request }) => {
        saved.push(await request.json());
        return HttpResponse.json(rules());
      }),
      http.get('*/api/v1/working-group-people', () => HttpResponse.json({ items: [] })),
    );
    renderRoute(<App />, '/working-groups/spending?group=all');

    await rowOf(/Item 1/);
    await user.click(screen.getByRole('button', { name: 'Sign: Item 1' }));
    const dialog = await screen.findByRole('dialog');
    const field = await within(dialog).findByRole('combobox', { name: 'Who is the cost centre manager?' });
    expect(within(dialog).queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Send to HTU' }));
    expect(await within(dialog).findByText(/The form needs the name/)).toBeInTheDocument();

    await user.click(field);
    await user.click(await within(dialog).findByRole('option', { name: /^Ada Lovelace/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('button', { name: 'Download' })).toBeInTheDocument();
    expect(within(dialog).queryByText('Upload the signed file first.')).not.toBeInTheDocument();
    expect(saved).toEqual([
      {
        expectedVersion: 3,
        projectThreshold: '100.00',
        offersThreshold: '500.00',
        request: {
          unitKind: 'referat',
          unitName: 'Makerspace',
          place: 'Graz',
          awarenessEmail: '',
          responsiblePersonId: expect.any(String),
        },
      },
    ]);
  });

  it('says why a file without a digital signature is refused', async () => {
    const user = userEvent.setup();
    serve(financeManager, { purchases: [toSign(1)] });
    server.use(
      http.put('*/api/v1/working-group-forms/:id/signed', () =>
        HttpResponse.json({ code: 'form_not_signed', message: 'x' }, { status: 422 }),
      ),
    );
    renderRoute(<App />, '/working-groups/spending?group=all');

    await rowOf(/Item 1/);
    await user.click(screen.getByRole('button', { name: 'Sign: Item 1' }));
    const dialog = await screen.findByRole('dialog');
    await user.upload(
      within(dialog).getByLabelText('Signed file'),
      new File(['%PDF-1.7'], 'signed.pdf', { type: 'application/pdf' }),
    );
    expect(await within(dialog).findByText(/A drawn signature or a picture does not count/)).toBeInTheDocument();
  });

  it('marks a form as handed in on paper', async () => {
    const user = userEvent.setup();
    const served = serve(financeManager, { purchases: [toSign(1)] });
    renderRoute(<App />, '/working-groups/spending?group=all');

    await rowOf(/Item 1/);
    await user.click(screen.getByRole('button', { name: 'Sign: Item 1' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'On paper' }));
    await user.click(within(dialog).getByRole('button', { name: 'I handed it in' }));
    await waitFor(() => expect(served.bodies.send).toEqual([{ expectedVersion: 5, onPaper: true }]));
  });

  it('signs several forms at once', async () => {
    const user = userEvent.setup();
    const served = serve(financeManager, { purchases: [toSign(1), toSign(2)] });
    renderRoute(<App />, '/working-groups/spending?group=all');

    await rowOf(/Item 1/);
    await user.click(await screen.findByRole('button', { name: 'Sign all 2' }));
    const dialog = await screen.findByRole('dialog');
    await user.upload(within(dialog).getByLabelText('Signed files'), [
      new File(['%PDF-1.7'], 'Eingangsrechnung-2-Item-2-signed.pdf', { type: 'application/pdf' }),
      new File(['%PDF-1.7'], 'Eingangsrechnung-1-Item-1-signed.pdf', { type: 'application/pdf' }),
    ]);
    expect(await within(dialog).findByText('Signature found.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Send to HTU' }));
    await waitFor(() => expect(served.bodies.send).toHaveLength(2));
  });

  it('marks arrival and returned money', async () => {
    const user = userEvent.setup();
    const served = serve(financeManager, {
      purchases: [
        purchase(1, { status: 'ordered', canMarkArrived: true }),
        purchase(2, {
          how: 'self',
          status: 'bought',
          form: form(42, { status: 'sent', waitingFor: undefined, canAnswer: true }),
        }),
      ],
    });
    renderRoute(<App />, '/working-groups/spending?group=all');

    await user.click(await rowOf(/Item 1/));
    await user.click(screen.getAllByRole('button', { name: /^It arrived/ })[0]);
    await waitFor(() => expect(served.bodies.arrived).toEqual([{ expectedVersion: 3 }]));

    await user.click(await rowOf(/Item 2/));
    await user.click(screen.getAllByRole('button', { name: /^The money arrived/ })[0]);
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(served.bodies.done).toEqual([{ expectedVersion: 5 }]));
  });

  it('asks for the project when the order reaches the threshold', async () => {
    const user = userEvent.setup();
    const served = serve(financeManager, {
      member: false,
      purchases: [
        purchase(1, { status: 'approved', estimatedTotal: '60.00' }),
        purchase(2, { status: 'approved', estimatedTotal: '50.00' }),
      ],
    });
    renderRoute(<App />, '/working-groups/spending');

    await user.click(await screen.findByRole('button', { name: /Collective order/ }));
    await user.click(await screen.findByRole('checkbox', { name: 'Select Item 1' }));
    expect(screen.queryByLabelText('Project it belongs to')).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Select Item 2' }));
    const select = await screen.findByLabelText('Project it belongs to');
    await user.type(screen.getByLabelText('Shop'), 'Reichelt');
    await user.click(screen.getByRole('button', { name: 'Mark as ordered' }));
    expect(await screen.findByText('Choose the project.')).toBeInTheDocument();
    expect(served.bodies.order).toBeUndefined();

    expect(within(select).getByRole('option', { name: 'P-1 Workshop' })).toBeInTheDocument();
    await user.selectOptions(select, pid(70));
    await user.click(screen.getByRole('button', { name: 'Mark as ordered' }));
    await waitFor(() => expect(served.bodies.order).toHaveLength(1));
    expect(served.bodies.order[0]).toEqual({
      shop: 'Reichelt',
      purchaseIds: [pid(1), pid(2)],
      projectId: pid(70),
    });
  });

  it('explains a refused action with the wording of its error code', async () => {
    const user = userEvent.setup();
    serve(financeManager, { purchases: [purchase(1, { canApprove: true })] });
    server.use(
      http.post('*/api/v1/working-group-purchases/:id/approve', () =>
        HttpResponse.json({ code: 'budget_period_closed', message: 'closed' }, { status: 409 }),
      ),
    );
    renderRoute(<App />, '/working-groups/spending?group=all');

    await user.click(await rowOf(/Item 1/));
    await user.click(screen.getAllByRole('button', { name: /^Approve/ })[0]);
    expect(await screen.findByText('The budget period is closed.')).toBeInTheDocument();
  });

  it('selects all approved purchases of the collective order at once', async () => {
    const user = userEvent.setup();
    serve(financeManager, {
      member: false,
      purchases: [purchase(1, { status: 'approved' }), purchase(2, { status: 'approved' })],
    });
    renderRoute(<App />, '/working-groups/spending');

    await user.click(await screen.findByRole('button', { name: /Collective order/ }));
    const all = await screen.findByRole('checkbox', { name: 'Select all' });
    await user.click(await screen.findByRole('checkbox', { name: 'Select Item 1' }));
    expect(all).toHaveProperty('indeterminate', true);
    await user.click(all);
    expect(screen.getByRole('checkbox', { name: 'Select Item 1' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select Item 2' })).toBeChecked();
    await user.click(all);
    expect(screen.getByRole('checkbox', { name: 'Select Item 2' })).not.toBeChecked();
  });

  it('books a cost directly for finance managers', async () => {
    const user = userEvent.setup();
    const served = serve(financeManager, { member: false });
    renderRoute(<App />, '/working-groups/spending');

    await user.click(await waitFor(() => menuButton('Costs and rules')));
    await user.click(await screen.findByText('Book a cost'));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Text'), 'Bench fee');
    await user.type(within(dialog).getByLabelText('Amount'), '12,5');
    await user.click(within(dialog).getByRole('button', { name: 'Book' }));

    await waitFor(() => expect(served.bodies.book).toHaveLength(1));
    expect(served.bodies.book[0]).toMatchObject({ groupId: printId, periodId, text: 'Bench fee', amount: '12.50' });
  });

  it('offers to attach a file only while the purchase can still change', async () => {
    const user = userEvent.setup();
    const served = serve(member, {
      purchases: [
        purchase(1, { canEdit: true }),
        purchase(2, { status: 'approved', canEdit: true }),
        purchase(3, { requester: grace }),
      ],
    });
    renderRoute(<App />, '/working-groups/spending');

    await user.click(await rowOf(/Item 1/));
    expect(screen.getByRole('button', { name: 'Attach a file' })).toBeInTheDocument();
    await user.upload(
      screen.getByLabelText('Offer or cart file'),
      new File(['offer'], 'offer.pdf', { type: 'application/pdf' }),
    );
    await waitFor(() => expect(served.headers.attach).toHaveLength(1));
    expect(served.headers.attach[0].get('x-file-name')).toBe('offer.pdf');

    await user.click(await rowOf(/Item 2/));
    expect(screen.queryByRole('button', { name: 'Attach a file' })).not.toBeInTheDocument();
    await user.click(await rowOf(/Item 3/));
    expect(screen.queryByRole('button', { name: 'Attach a file' })).not.toBeInTheDocument();
  });

  it('removes the personal data of a purchase for finance managers only', async () => {
    const user = userEvent.setup();
    const served = serve(financeManager, { purchases: [purchase(1)] });
    renderRoute(<App />, '/working-groups/spending?group=all');

    await user.click(await rowOf(/Item 1/));
    await user.click(await waitFor(() => menuButton('More actions')));
    await user.click(await screen.findByText('Remove personal data…'));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Item text and link' }));
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(served.bodies.redact).toEqual([{ expectedVersion: 3, text: true, files: false }]));
  });

  it('warns when the list is truncated', async () => {
    serve(member, { purchases: [purchase(1)], truncated: true });
    renderRoute(<App />, '/working-groups/spending');
    expect(await screen.findByText('Not everything is shown.')).toBeInTheDocument();
  });
});

describe('working group budget', () => {
  it('saves a changed share of a group', async () => {
    const user = userEvent.setup();
    const served = serve(financeManager);
    renderRoute(<App />, '/working-groups/budget');

    expect(await screen.findByRole('heading', { name: 'Budget' })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /Printing/ }));
    const given = await screen.findByLabelText('Given');
    await user.clear(given);
    await user.type(given, '450');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(served.bodies.share).toEqual([{ amount: '450.00' }]));
  });
});
