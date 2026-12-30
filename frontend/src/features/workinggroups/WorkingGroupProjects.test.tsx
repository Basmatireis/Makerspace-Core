import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkingGroupProject, WorkingGroupPurchase } from '../../api/generated/models';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import {
  ada,
  budget,
  form,
  groupSummary,
  itemId,
  offerIds,
  period,
  pid,
  printId,
  project,
  projectWithOffers,
  purchase,
} from './financeTestFixtures';

interface Served {
  bodies: Record<string, unknown[]>;
}

function serve(
  permissions: PermissionId[],
  options: {
    member?: boolean;
    projects?: WorkingGroupProject[];
    purchases?: WorkingGroupPurchase[];
  } = {},
): Served {
  const served: Served = { bodies: {} };
  const record = async (name: string, request: Request) => {
    (served.bodies[name] ??= []).push(await request.json());
  };
  const projects = options.projects ?? [];
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/working-groups', () =>
      HttpResponse.json({ items: [groupSummary(printId, 'Printing', options.member ?? true)] }),
    ),
    http.get('*/api/v1/working-group-budget-periods', () => HttpResponse.json({ items: [period] })),
    http.get('*/api/v1/working-group-budget', () => HttpResponse.json(budget)),
    http.get('*/api/v1/working-group-purchases', () => HttpResponse.json({ items: options.purchases ?? [] })),
    http.get('*/api/v1/working-group-finance-rules', () =>
      HttpResponse.json({ projectThreshold: '100.00', offersThreshold: '500.00', projectRequests: [], version: 1 }),
    ),
    http.get('*/api/v1/working-group-projects', () => HttpResponse.json({ items: projects })),
    http.get('*/api/v1/working-group-projects/:id', ({ params }) => {
      const found = projects.find((entry) => entry.id === params.id);
      return found ? HttpResponse.json(found) : HttpResponse.json({ code: 'not_found', message: 'x' }, { status: 404 });
    }),
    ...(['submit', 'return', 'decline', 'approve', 'wiref-decision', 'complete', 'reopen', 'advance'] as const).map(
      (action) =>
        http.post(`*/api/v1/working-group-projects/:id/${action}`, async ({ request }) => {
          await record(action, request);
          return HttpResponse.json(projects[0] ?? project(1));
        }),
    ),
    http.put('*/api/v1/working-group-projects/:id/budget', async ({ request }) => {
      await record('budget', request);
      return HttpResponse.json(projects[0] ?? project(1));
    }),
    http.delete('*/api/v1/working-group-projects/:id', ({ params }) => {
      (served.bodies.delete ??= []).push(params.id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete('*/api/v1/working-group-projects/:id/offers/:offerId', ({ params }) => {
      (served.bodies.deleteOffer ??= []).push(params.offerId);
      return HttpResponse.json(projects[0] ?? project(1));
    }),
    http.post('*/api/v1/working-group-projects/:id/items/:itemId/offers-waiver', async ({ request }) => {
      await record('offers-waiver', request);
      return HttpResponse.json(projects[0] ?? project(1));
    }),
    http.post('*/api/v1/working-group-purchases/:id/to-project', async ({ request }) => {
      await record('to-project', request);
      return HttpResponse.json(project(77, { title: 'From a purchase' }));
    }),
  );
  return served;
}

const member: PermissionId[] = [PermissionId.working_groupsread];
const financeManager = [PermissionId.working_groupsread, PermissionId.working_group_financesmanage];

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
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

describe('working group projects', () => {
  it('groups the list and shows the purchase when a sub-row is selected', async () => {
    const user = userEvent.setup();
    serve(member, {
      projects: [project(1, { status: 'draft' }), project(2, { status: 'submitted', title: 'Laser upgrade' })],
      purchases: [purchase(11, { projectId: pid(1), status: 'planned' })],
    });
    renderRoute(<App />, '/working-groups/projects');

    expect(await screen.findByRole('heading', { name: /Waiting for approval/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Drafts/ })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /Item 11/ }));
    expect(await screen.findByText('Purchase · Printing')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open project' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Laser upgrade/ }));
    expect(await screen.findByRole('link', { name: 'Open project' })).toBeInTheDocument();
  });

  it('tells a non-member what projects are for', async () => {
    serve(member, { member: false });
    renderRoute(<App />, '/working-groups/projects');
    expect(await screen.findByText('Projects are for the members of a working group.')).toBeInTheDocument();
  });

  it('offers no project start to a finance manager who is in no group', async () => {
    serve(financeManager, { member: false });
    renderRoute(<App />, '/working-groups/projects');

    expect(await screen.findByText('Only members of a working group can start projects.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start a project' })).not.toBeInTheDocument();
  });

  it('starts in the own group, and the budget can be another one', async () => {
    const user = userEvent.setup();
    const served = serve(member);
    server.use(
      http.post('*/api/v1/working-group-projects', async ({ request }) => {
        (served.bodies.create ??= []).push(await request.json());
        return HttpResponse.json(project(1));
      }),
    );
    renderRoute(<App />, '/working-groups/projects');

    await user.click(await screen.findByRole('button', { name: 'Start a project' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Working group')).toHaveValue(printId);
    await user.type(within(dialog).getByLabelText('Title'), 'Laser');
    await user.selectOptions(within(dialog).getByLabelText('Budget'), 'external');
    await user.click(within(dialog).getByRole('button', { name: 'Start project' }));
    await waitFor(() => expect(served.bodies.create).toHaveLength(1));
    expect(served.bodies.create[0]).toMatchObject({ groupId: printId, title: 'Laser', budgetSource: 'external' });
  });

  it('says that only members may start when the server refuses', async () => {
    const user = userEvent.setup();
    serve(member);
    server.use(
      http.post('*/api/v1/working-group-projects', () =>
        HttpResponse.json({ code: 'forbidden', message: 'no' }, { status: 403 }),
      ),
    );
    renderRoute(<App />, '/working-groups/projects');

    await user.click(await screen.findByRole('button', { name: 'Start a project' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Title'), 'Laser');
    await user.click(within(dialog).getByRole('button', { name: 'Start project' }));

    expect(await within(dialog).findByText(/Only members of this working group can do this/)).toBeInTheDocument();
  });

  it('starts a project with 0 people taking part', async () => {
    const user = userEvent.setup();
    serve(member);
    let sent: { people?: number } | undefined;
    server.use(
      http.post('*/api/v1/working-group-projects', async ({ request }) => {
        sent = (await request.json()) as { people?: number };
        return HttpResponse.json({ code: 'forbidden', message: 'no' }, { status: 403 });
      }),
    );
    renderRoute(<App />, '/working-groups/projects');

    await user.click(await screen.findByRole('button', { name: 'Start a project' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Title'), 'Laser');
    const people = within(dialog).getByLabelText('People taking part');
    await user.clear(people);
    await user.type(people, '0');
    await user.click(within(dialog).getByRole('button', { name: 'Start project' }));

    await waitFor(() => expect(sent?.people).toBe(0));
  });

  it('names the field the server refused', async () => {
    const user = userEvent.setup();
    serve(member);
    server.use(
      http.post('*/api/v1/working-group-projects', () =>
        HttpResponse.json(
          { code: 'validation_failed', message: 'Request validation failed', details: { reason: 'endsOn' } },
          { status: 422 },
        ),
      ),
    );
    renderRoute(<App />, '/working-groups/projects');

    await user.click(await screen.findByRole('button', { name: 'Start a project' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Title'), 'Laser');
    await user.click(within(dialog).getByRole('button', { name: 'Start project' }));

    expect(await within(dialog).findAllByText(/"Until" must not be before "From"/)).not.toHaveLength(0);
  });

  const open = (over: Partial<WorkingGroupProject> = {}, permissions = member, purchases?: WorkingGroupPurchase[]) => {
    const served = serve(permissions, { projects: [project(1, over)], purchases });
    renderRoute(<App />, `/working-groups/projects/${pid(1)}`);
    return served;
  };

  it('puts a purchase that is not in the plan into the cost plan', async () => {
    const user = userEvent.setup();
    let called = '';
    open({}, member, [purchase(11, { projectId: pid(1), status: 'planned', item: 'Filament' })]);
    server.use(
      http.post('*/api/v1/working-group-projects/:projectId/purchases/:purchaseId/plan-item', ({ params }) => {
        called = `${String(params.projectId)}/${String(params.purchaseId)}`;
        return HttpResponse.json(project(1), { status: 201 });
      }),
    );

    expect(await screen.findByText('Not in the plan')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add “Filament” to the plan' }));
    await waitFor(() => expect(called).toBe(`${pid(1)}/${pid(11)}`));
  });

  it('does not offer purchases on a project to a finance manager outside the group', async () => {
    serve(financeManager, {
      member: false,
      projects: [project(1, { status: 'running', canEdit: false, canSubmit: false, requester: undefined })],
    });
    renderRoute(<App />, `/working-groups/projects/${pid(1)}`);
    await screen.findByText('Laser tube');
    expect(screen.queryByRole('button', { name: 'Buy Laser tube' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buy something' })).not.toBeInTheDocument();
  });

  it('shows what is missing instead of the hand-in, and hands in once it is complete', async () => {
    const { unmount } = (() => {
      serve(member, { projects: [project(1, { goal: '', checklist: { complete: false, open: ['goal_missing'] } })] });
      return renderRoute(<App />, `/working-groups/projects/${pid(1)}`);
    })();
    expect(await screen.findByText('What it is for')).toBeInTheDocument();
    expect(screen.getByText('Once this is complete you can hand it in.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hand in' })).not.toBeInTheDocument();
    unmount();

    const user = userEvent.setup();
    const served = open();
    await user.click(await screen.findByRole('button', { name: 'Hand in' }));
    await waitFor(() => expect(served.bodies.submit).toEqual([{ expectedVersion: 4 }]));
  });

  it('requires a reason to ask for changes', async () => {
    const user = userEvent.setup();
    const served = open({ status: 'submitted', canDecide: true, canEdit: false, canSubmit: false }, financeManager);

    await user.click(await screen.findByRole('button', { name: 'Ask for changes' }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Send back' });
    await user.click(save);
    expect(served.bodies.return).toBeUndefined();
    await user.type(within(dialog).getByRole('textbox'), 'Add offers');
    await user.click(save);
    await waitFor(() => expect(served.bodies.return).toEqual([{ expectedVersion: 4, reason: 'Add offers' }]));
  });

  it('approves with one click, without any signature in the app', async () => {
    const user = userEvent.setup();
    const served = open({ status: 'submitted', canDecide: true, canEdit: false, canSubmit: false }, financeManager);
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(served.bodies.approve).toEqual([{ expectedVersion: 4 }]));
  });

  it('shows why a project was declined and asks again or deletes it', async () => {
    const user = userEvent.setup();
    const served = open({
      status: 'declined',
      canEdit: false,
      canSubmit: false,
      canReopen: true,
      canDelete: true,
      history: [
        { status: 'declined', at: '2026-03-03T10:00:00Z', reason: 'No budget this year.', person: ada } as never,
      ],
    });
    expect(await screen.findAllByText('No budget this year.')).not.toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Change and ask again' }));
    await waitFor(() => expect(served.bodies.reopen).toEqual([{ expectedVersion: 4 }]));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: /Delete/ }));
    await waitFor(() => expect(served.bodies.delete).toEqual([pid(1)]));
  });

  it('records what HTU decided with the number and the chosen offer', async () => {
    const user = userEvent.setup();
    const served = serve(financeManager, {
      projects: [
        projectWithOffers(3, {
          status: 'wiref',
          canEdit: false,
          canSubmit: false,
          forms: [
            form(30, {
              kind: 'project_request',
              status: 'sent',
              projectId: pid(1),
              waitingFor: undefined,
              canAnswer: true,
            }),
          ],
        }),
      ],
    });
    renderRoute(<App />, `/working-groups/projects/${pid(1)}`);

    await user.click(await screen.findByRole('button', { name: 'HTU approved it' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Project number'), 'PA 12');
    await user.selectOptions(within(dialog).getByLabelText('Offer for Laser tube'), offerIds[1]);
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(served.bodies['wiref-decision']).toEqual([
        { expectedVersion: 4, number: 'PA 12', chosenOffers: [{ itemId, offerId: offerIds[1] }] },
      ]),
    );
  });

  it('turns a purchase into a project and opens it', async () => {
    const user = userEvent.setup();
    const served = serve(member, { purchases: [purchase(11, { needsProject: true, canEdit: true })] });
    renderRoute(<App />, '/working-groups/purchases');

    await user.click(await screen.findByRole('button', { name: /^Make it a project/ }));
    await waitFor(() => expect(served.bodies['to-project']).toEqual([{ expectedVersion: 3 }]));
  });

  it('asks for an advance and says when HTU transfers it', async () => {
    const user = userEvent.setup();
    const served = open({
      status: 'running',
      startsOn: '2099-03-05',
      endsOn: '2099-03-05',
      canEdit: false,
      canSubmit: false,
      canAskAdvance: true,
    });
    await user.click(await screen.findByRole('button', { name: 'Ask for an advance' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('HTU transfers it on 02.03.2099, three working days before.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Amount'), '200');
    await user.type(within(dialog).getByLabelText('Your IBAN'), 'AT61 1904 3002 3457 3201');
    await user.click(within(dialog).getByRole('button', { name: 'Fill in the form' }));
    await waitFor(() => expect(served.bodies.advance).toHaveLength(1));
    expect(served.bodies.advance[0]).toMatchObject({ amount: '200.00', iban: 'AT61 1904 3002 3457 3201' });
  });

  it('asks for the Vorschussantrag before a project with an advance is handed in', async () => {
    const user = userEvent.setup();
    const served = open({
      advanceRequested: true,
      canAskAdvance: true,
      startsOn: '2099-03-05',
      checklist: { complete: false, open: ['advance_missing'] },
    });
    expect(await screen.findByText('Vorschussantrag for the advance')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hand in' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fill in the Vorschussantrag' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Amount'), '120');
    await user.type(within(dialog).getByLabelText('Your IBAN'), 'AT61 1904 3002 3457 3201');
    await user.click(within(dialog).getByRole('button', { name: 'Fill in the form' }));
    await waitFor(() => expect(served.bodies.advance).toMatchObject([{ amount: '120.00' }]));
  });

  it('lets management sign the Projektantrag and the Vorschussantrag together and sends one mail', async () => {
    const user = userEvent.setup();
    const signed = { projectId: pid(1), canSend: true, waitingFor: undefined };
    const forms = [
      form(30, { ...signed, kind: 'project_request' }),
      form(31, { ...signed, kind: 'advance', withRequest: true, canSend: false }),
    ];
    const sent: unknown[] = [];
    server.use(
      http.post('*/api/v1/working-group-forms/:id/send', ({ params }) => {
        sent.push(params.id);
        return HttpResponse.json({ ...forms[0], status: 'sent' });
      }),
    );
    const advance = { formId: pid(31), amount: '120.00', status: 'asked', spent: '0.00', open: '0.00' } as const;
    open({ status: 'wiref', canEdit: false, canSubmit: false, advanceRequested: true, forms, advance });
    await user.click(await screen.findByRole('button', { name: 'Send both to HTU' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Projektantrag')).toBeInTheDocument();
    expect(within(dialog).getByText('Vorschussantrag')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Send to HTU' }));
    await waitFor(() => expect(sent).toEqual([pid(30)]));
  });

  it('waits for whoever gets the advance before management signs', async () => {
    const forms = [
      form(30, { kind: 'project_request', canSign: true, canSend: true }),
      form(31, { kind: 'advance', withRequest: true, waitingFor: 'recipient', payeeName: 'Ada Lovelace' }),
    ];
    open({ status: 'wiref', canEdit: false, canSubmit: false, forms });
    expect(await screen.findByText(/needs the signature of Ada Lovelace first/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Sign/ })).not.toBeInTheDocument();
  });

  it('points out the awareness concept from 100 people on', async () => {
    const user = userEvent.setup();
    serve(member);
    renderRoute(<App />, '/working-groups/projects');
    await user.click(await screen.findByRole('button', { name: 'Start a project' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('Awareness concept (PDF)')).not.toBeInTheDocument();
    const people = within(dialog).getByLabelText('People taking part');
    await user.clear(people);
    await user.type(people, '120');
    expect(await within(dialog).findByText('Awareness concept (PDF)')).toBeInTheDocument();
    expect(within(dialog).getByText(/100 or more people/)).toBeInTheDocument();
  });
});

describe('the offers of an item', () => {
  const openOffers = (count: number, over: Partial<WorkingGroupProject> = {}, permissions = member) => {
    const served = serve(permissions, { projects: [projectWithOffers(count, over)] });
    renderRoute(<App />, `/working-groups/projects/${pid(1)}`);
    return served;
  };

  it('shows a place for each missing offer and asks before removing one', async () => {
    const user = userEvent.setup();
    const served = openOffers(2);
    expect(await screen.findAllByRole('button', { name: 'Offer' })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Remove the offer of Shop 2' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(served.bodies.deleteOffer).toBeUndefined();
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(served.bodies.deleteOffer).toEqual([offerIds[1]]));
  });

  it('offers no change to someone who may not edit the plan', async () => {
    openOffers(2, { canEdit: false, canSubmit: false, status: 'submitted' });
    expect(await screen.findByText('Missing')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove the offer/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Offer' })).not.toBeInTheDocument();
  });

  it('lets management go without three offers, and only while some are missing', async () => {
    const user = userEvent.setup();
    const served = openOffers(1, { status: 'submitted' }, financeManager);
    await user.click(await screen.findByRole('button', { name: 'Go without three offers' }));
    await waitFor(() => expect(served.bodies['offers-waiver']).toEqual([{ expectedVersion: 4, waived: true }]));
  });

  it('does not offer the exception to members or once all offers are there', async () => {
    openOffers(3, { status: 'submitted' }, financeManager);
    await screen.findByText('Laser tube');
    expect(screen.queryByRole('button', { name: 'Go without three offers' })).not.toBeInTheDocument();
  });
});
