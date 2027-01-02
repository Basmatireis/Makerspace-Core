import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  MaintenancePlan,
  WorkingGroup,
  WorkingGroupComment,
  WorkingGroupSummary,
  WorkingGroupTicket,
  WorkingGroupTodo,
} from '../../api/generated/models';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture, fixturePersonId, otherPersonId } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { addDays, todayOn } from './taskModel';

const manageToo = [PermissionId.working_groupsread, PermissionId.working_groupsmanage];

const printId = '0192f6f8-743e-7c77-a349-cd07c3e8e001';
const woodId = '0192f6f8-743e-7c77-a349-cd07c3e8e002';
const colTodo = { id: '0192f6f8-743e-7c77-a349-cd07c3e8c001', name: 'To do' };
const colProgress = { id: '0192f6f8-743e-7c77-a349-cd07c3e8c002', name: 'In progress' };
const ada = { personId: fixturePersonId, displayName: 'Ada Lovelace' };
const grace = { personId: otherPersonId, displayName: 'Grace Hopper' };

const printGroup: WorkingGroup = {
  id: printId,
  name: 'Printing',
  description: '',
  lead: grace,
  memberCount: 2,
  machineCount: 1,
  isMember: true,
  isLead: false,
  version: 4,
  members: [
    { ...grace, isLead: true, joinedAt: '2026-01-01T00:00:00Z' },
    { ...ada, isLead: false, joinedAt: '2026-01-02T00:00:00Z' },
  ],
  machines: [{ id: '0192f6f8-743e-7c77-a349-cd07c3e8e101', name: 'Prusa CORE One' }],
  places: [],
  columns: [colTodo, colProgress],
  canEdit: true,
  canManage: false,
};
const woodGroup: WorkingGroup = {
  ...printGroup,
  id: woodId,
  name: 'Woodworking',
  isMember: false,
  members: [{ ...grace, isLead: true, joinedAt: '2026-01-01T00:00:00Z' }],
  machines: [],
  columns: [colTodo],
  canEdit: false,
};

const summary = (group: WorkingGroup): WorkingGroupSummary => ({
  id: group.id,
  name: group.name,
  description: group.description,
  lead: group.lead,
  memberCount: group.memberCount,
  machineCount: group.machineCount,
  isMember: group.isMember,
  isLead: group.isLead,
});

const ticket = (over: Partial<WorkingGroupTicket>): WorkingGroupTicket => ({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8d001',
  groupId: printId,
  groupName: 'Printing',
  kind: 'problem',
  subject: 'Printer jams',
  body: 'It jams at the first layer.',
  status: 'new',
  author: grace,
  followerCount: 0,
  isFollowing: false,
  isMine: false,
  commentCount: 0,
  inside: true,
  version: 1,
  createdAt: '2026-01-01T10:00:00Z',
  updatedAt: '2026-01-01T10:00:00Z',
  ...over,
});

const todo = (over: Partial<WorkingGroupTodo>): WorkingGroupTodo => ({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8f001',
  groupId: printId,
  groupName: 'Printing',
  title: 'Order nozzles',
  dueOn: addDays(todayOn(), 2),
  columnId: colTodo.id,
  done: false,
  isMine: false,
  commentCount: 0,
  version: 1,
  createdAt: '2026-01-01T10:00:00Z',
  updatedAt: '2026-01-01T10:00:00Z',
  ...over,
});

const inboxTicket = ticket({});
const plannedTicket = ticket({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8d002',
  subject: 'Belt squeaks',
  status: 'planned',
  columnId: colProgress.id,
  dueOn: addDays(todayOn(), 3),
  assignee: ada,
  isMine: true,
  version: 3,
});
const woodTicket = ticket({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8d003',
  groupId: woodId,
  groupName: 'Woodworking',
  subject: 'Saw is blunt',
  inside: false,
});
const lateTodo = todo({ title: 'Clean the bed', dueOn: addDays(todayOn(), -2) });
const nextTodo = todo({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8f002',
  title: 'Order nozzles',
  repeatEveryDays: 7,
});

interface Served {
  bodies: Record<string, unknown[]>;
}

function serve(
  permissions: PermissionId[],
  options: {
    groups?: WorkingGroup[];
    tickets?: WorkingGroupTicket[];
    todos?: WorkingGroupTodo[];
    truncated?: boolean;
    comments?: WorkingGroupComment[];
    plans?: MaintenancePlan[];
  } = {},
): Served {
  const groups = options.groups ?? [printGroup, woodGroup];
  const tickets = options.tickets ?? [inboxTicket, plannedTicket, woodTicket];
  const todos = options.todos ?? [lateTodo, nextTodo];
  const served: Served = { bodies: {} };
  const record = (name: string, body: unknown) => (served.bodies[name] ??= []).push(body);
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/working-groups', () => HttpResponse.json({ items: groups.map(summary) })),
    ...groups.map((group) => http.get(`*/api/v1/working-groups/${group.id}`, () => HttpResponse.json(group))),
    http.get('*/api/v1/working-group-tickets', () =>
      HttpResponse.json({ items: tickets, truncated: options.truncated }),
    ),
    http.get('*/api/v1/working-group-todos', () => HttpResponse.json({ items: todos })),
    http.get('*/api/v1/machine-maintenance', () => HttpResponse.json({ items: options.plans ?? [] })),
    http.get('*/api/v1/working-group-tickets/:id', ({ params }) =>
      HttpResponse.json({
        ticket: tickets.find((candidate) => candidate.id === params.id),
        followers: [],
        comments: options.comments ?? [],
      }),
    ),
    http.get('*/api/v1/working-group-todos/:id', ({ params }) =>
      HttpResponse.json({ todo: todos.find((candidate) => candidate.id === params.id), comments: [] }),
    ),
    http.post('*/api/v1/working-group-tickets/:id/plan', async ({ request, params }) => {
      record('plan', await request.json());
      return HttpResponse.json({
        ticket: tickets.find((candidate) => candidate.id === params.id),
        followers: [],
        comments: [],
      });
    }),
    http.post('*/api/v1/working-group-tickets/:id/close', async ({ request, params }) => {
      record('close', await request.json());
      return HttpResponse.json({
        ticket: tickets.find((candidate) => candidate.id === params.id),
        followers: [],
        comments: [],
      });
    }),
    http.patch('*/api/v1/working-group-tickets/:id', async ({ request, params }) => {
      record('patch', await request.json());
      return HttpResponse.json({
        ticket: tickets.find((candidate) => candidate.id === params.id),
        followers: [],
        comments: [],
      });
    }),
    http.put('*/api/v1/working-group-tickets/:id/follow', ({ params }) => {
      record('follow', params.id);
      return HttpResponse.json({
        ticket: tickets.find((candidate) => candidate.id === params.id),
        followers: [],
        comments: [],
      });
    }),
    http.delete('*/api/v1/working-group-tickets/:id', ({ params }) => {
      record('deleteTicket', params.id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete('*/api/v1/working-group-tickets/:id/comments/:commentId', ({ params }) => {
      record('deleteComment', params.commentId);
      return HttpResponse.json({ ticket: tickets[0], followers: [], comments: [] });
    }),
    http.patch('*/api/v1/working-group-todos/:id', async ({ request, params }) => {
      record('patchTodo', await request.json());
      return HttpResponse.json({ todo: todos.find((candidate) => candidate.id === params.id), comments: [] });
    }),
    http.post('*/api/v1/working-group-todos/:id/done', ({ params }) => {
      record('done', params.id);
      return HttpResponse.json({ todo: todos.find((candidate) => candidate.id === params.id), comments: [] });
    }),
    http.post('*/api/v1/working-group-todos', async ({ request }) => {
      record('createTodo', await request.json());
      return HttpResponse.json({ todo: todos[0], comments: [] }, { status: 201 });
    }),
    http.put('*/api/v1/working-groups/:id/columns', async ({ request }) => {
      record('columns', await request.json());
      return HttpResponse.json(printGroup);
    }),
  );
  return served;
}

const plan = (over: Partial<MaintenancePlan> = {}): MaintenancePlan => ({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8a101',
  machineId: '0192f6f8-743e-7c77-a349-cd07c3e8e101',
  machineName: 'Prusa CORE One',
  workingGroup: { id: printId, name: 'Printing' },
  task: 'Grease the screws',
  everyDays: 30,
  steps: [],
  blocksUse: true,
  aheadDays: 7,
  due: { state: 'late', by: 'days', days: -2, used: 32, limit: 30 },
  records: [],
  isMine: false,
  canChange: true,
  version: 1,
  ...over,
});

/** Icon-only buttons are named by their tooltip text; the button sits next to it. */
const buttonOf = (label: HTMLElement) =>
  label.closest('.cds--popover-container')!.querySelector('button') as HTMLButtonElement;
const iconButton = (label: string) => buttonOf(screen.getByText(label, { selector: '.cds--tooltip-content' }));
const findIconButton = async (label: string) =>
  buttonOf(await screen.findByText(label, { selector: '.cds--tooltip-content' }));

const printTab = `/working-groups/tasks?group=${printId}`;
const readOnly = [PermissionId.working_groupsread];

beforeEach(() => {
  // Wide enough for the side panel (the default test setup answers "does not match").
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

describe('working group tickets and to-dos', () => {
  it('leaves only reading to a member without room access', async () => {
    serve(readOnly);
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json({ ...currentUserFixture(readOnly), roomAccessWithdrawn: true }),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<App />, printTab);

    await user.click(await screen.findByText('Printer jams'));
    expect(await screen.findByText('It jams at the first layer.')).toBeInTheDocument();
    for (const name of ['Write a ticket', 'New to-do', 'Plan it', 'I have this too', 'Post']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('lists the items of a group under their headings with counts', async () => {
    serve(readOnly);
    renderRoute(<App />, printTab);

    expect(await screen.findByRole('heading', { name: 'Tickets & to-dos' })).toBeInTheDocument();
    expect((await screen.findAllByRole('tab')).map((tab) => tab.textContent)).toEqual([
      'All groups',
      'Makerspace',
      'Printing',
      'Woodworking',
    ]);
    expect(await screen.findByRole('button', { name: /Printer jams/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Belt squeaks/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Saw is blunt/ })).not.toBeInTheDocument();

    const summaryCard = screen.getByRole('region', { name: 'Open tickets and to-dos' });
    expect(within(summaryCard).getByText('4')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Inbox/ })).toHaveTextContent('Inbox 1');
    expect(screen.getByRole('heading', { name: /Overdue/ })).toHaveTextContent('Overdue 1');
    expect(screen.getByRole('heading', { name: /This week/ })).toHaveTextContent('This week 2');
    expect(screen.getByText('Nothing selected')).toBeInTheDocument();
  });

  it('filters by a status column and by the Unassigned tile', async () => {
    const user = userEvent.setup();
    serve(readOnly);
    renderRoute(<App />, printTab);
    await screen.findByRole('button', { name: /Printer jams/ });

    const overdue = screen.getByRole('button', { name: /^1\s*Overdue$/ });
    expect(overdue).toHaveAttribute('aria-pressed', 'false');
    await user.click(overdue);
    expect(overdue).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Clean the bed/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Printer jams/ })).not.toBeInTheDocument();
    await user.click(overdue);

    await user.click(screen.getByRole('button', { name: /^Unassigned/ }));
    expect(screen.getByRole('button', { name: /Printer jams/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Order nozzles/ })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Belt squeaks/ })).not.toBeInTheDocument();
  });

  it('shows an outside person no to-dos and no New to-do, but lets them follow a ticket', async () => {
    const user = userEvent.setup();
    const served = serve(readOnly, {
      groups: [{ ...printGroup, isMember: false, canEdit: false }, woodGroup],
      tickets: [{ ...inboxTicket, inside: false }],
      todos: [],
    });
    renderRoute(<App />, printTab);

    expect(await screen.findByRole('button', { name: /Printer jams/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New to-do' })).not.toBeInTheDocument();
    expect(screen.queryByText('Edit columns')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Write a ticket' })).toBeInTheDocument();
    expect(screen.queryByText(/Order nozzles/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Printer jams/ }));
    expect(screen.queryByRole('button', { name: 'Plan it' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'I have this too' }));
    await waitFor(() => expect(served.bodies.follow).toEqual([inboxTicket.id]));
  });

  it('plans a ticket through the dialog and closes another one as declined only with an answer', async () => {
    const user = userEvent.setup();
    const served = serve(readOnly);
    renderRoute(<App />, printTab);
    await user.click(await screen.findByRole('button', { name: /Printer jams/ }));

    await user.click(await screen.findByRole('button', { name: 'Plan it' }));
    const plan = await screen.findByRole('dialog', { name: 'Plan it' });
    await user.selectOptions(within(plan).getByLabelText('Column'), colProgress.id);
    await user.click(within(plan).getByRole('button', { name: 'Plan it' }));
    await waitFor(() =>
      expect(served.bodies.plan).toEqual([
        { columnId: colProgress.id, assigneePersonId: fixturePersonId, dueOn: addDays(todayOn(), 7) },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Plan it' })).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Answer and close' }));
    const close = await screen.findByRole('dialog', { name: 'Answer and close' });
    await user.click(within(close).getByLabelText('Declined'));
    await user.click(within(close).getByRole('button', { name: 'Close the ticket' }));
    expect(await within(close).findByText('Write an answer when you decline.')).toBeInTheDocument();
    expect(served.bodies.close).toBeUndefined();

    await user.type(within(close).getByLabelText(/Answer for Grace/), 'Out of scope.');
    await user.click(within(close).getByRole('button', { name: 'Close the ticket' }));
    await waitFor(() => expect(served.bodies.close).toEqual([{ outcome: 'declined', answer: 'Out of scope.' }]));
  });

  it('lists maintenance that is due among the to-dos, but not what is only due later', async () => {
    const user = userEvent.setup();
    const machine = { machineId: '0192f6f8-743e-7c77-a349-cd07c3e8e101', machineName: 'Prusa CORE One' };
    const due = plan({ ...machine, assignee: ada, isMine: true });
    const later = plan({
      ...machine,
      id: '0192f6f8-743e-7c77-a349-cd07c3e8a102',
      task: 'Replace the filter',
      due: { state: 'later', by: 'days', days: 60 },
    });
    serve(readOnly, { plans: [due, later] });
    renderRoute(<App />, printTab);

    await user.click(await screen.findByRole('button', { name: /Grease the screws/ }));
    expect(screen.getByRole('heading', { name: /Overdue/ })).toHaveTextContent('Overdue 2');
    expect(screen.queryByText('Replace the filter')).not.toBeInTheDocument();
    // The panel is the plan of the machine, with the way to do it.
    expect(await screen.findByRole('link', { name: 'Prusa CORE One' })).toHaveAttribute(
      'href',
      `/workshop/machines/${machine.machineId}`,
    );
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
  });

  it('leaves out maintenance the caller may not do', async () => {
    serve(readOnly, { plans: [plan({ canChange: false })] });
    renderRoute(<App />, printTab);
    await screen.findByRole('button', { name: /Printer jams/ });
    expect(screen.queryByText('Grease the screws')).not.toBeInTheDocument();
  });

  it('sends the expected version with an inline assignee change', async () => {
    const user = userEvent.setup();
    const served = serve(readOnly);
    renderRoute(<App />, printTab);
    await user.click(await screen.findByRole('button', { name: /Belt squeaks/ }));

    await user.click(await screen.findByRole('combobox', { name: 'Who' }));
    await user.click(await screen.findByRole('option', { name: /Grace Hopper/ }));
    await waitFor(() => expect(served.bodies.patch).toEqual([{ expectedVersion: 3, assigneePersonId: otherPersonId }]));
  });

  it('saves the reordered columns from the dialog', async () => {
    const user = userEvent.setup();
    const served = serve(readOnly);
    renderRoute(<App />, printTab);
    await screen.findByRole('button', { name: /Printer jams/ });

    await user.click(await findIconButton('Edit columns'));
    const dialog = await screen.findByRole('dialog', { name: 'Edit columns' });
    expect(within(dialog).getByText('Inbox and Done are fixed.')).toBeInTheDocument();
    await user.click(buttonOf(within(dialog).getAllByText('Move up', { selector: '.cds--tooltip-content' })[1]));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(served.bodies.columns).toEqual([
        {
          columns: [
            { id: colProgress.id, name: 'In progress' },
            { id: colTodo.id, name: 'To do' },
          ],
        },
      ]),
    );
  });

  it('offers the board on a group tab only', async () => {
    const user = userEvent.setup();
    serve(readOnly);
    const { router } = renderRoute(<App />, printTab);
    await screen.findByRole('button', { name: /Printer jams/ });
    expect(iconButton('Board view')).toBeInTheDocument();
    await user.click(iconButton('Board view'));
    expect(await screen.findByRole('group', { name: 'Board' })).toBeInTheDocument();
    expect(router.state.location.search).toContain('view=board');

    await user.click(screen.getByRole('tab', { name: 'All groups' }));
    expect(await screen.findByRole('button', { name: /Saw is blunt/ })).toBeInTheDocument();
    expect(screen.queryByText('Board view')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Board' })).not.toBeInTheDocument();
  });
});

describe('to-dos of the whole makerspace', () => {
  const general = (over: Partial<WorkingGroupTodo>) =>
    todo({
      groupId: undefined,
      groupName: undefined,
      columnId: undefined,
      dueOn: undefined,
      createdBy: grace,
      ...over,
    });
  const bin = general({ id: '0192f6f8-743e-7c77-a349-cd07c3e8f011', title: 'Empty the bin' });
  const plants = general({
    id: '0192f6f8-743e-7c77-a349-cd07c3e8f012',
    title: 'Water the plants',
    dueOn: addDays(todayOn(), 5),
    repeatEveryDays: 7,
  });
  const outside = [{ ...printGroup, isMember: false, isLead: false, canEdit: false }];
  const page = '/working-groups/tasks';

  it('is the first tab, without tickets, groups or a board, and ticks off a to-do in its row', async () => {
    const user = userEvent.setup();
    const served = serve(readOnly, { groups: outside, todos: [bin, plants, nextTodo] });
    renderRoute(<App />, page);

    expect(await screen.findByRole('button', { name: /Empty the bin.*Grace/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Makerspace' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('button', { name: /Order nozzles|Printer jams/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Write a ticket' })).not.toBeInTheDocument();
    expect(screen.queryByText('Board view')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mark as done: Water the plants' }));
    expect(await screen.findByText('Water the plants. It comes back every week.')).toBeInTheDocument();
    expect(served.bodies.done).toEqual([plants.id]);
  });

  it('lets a member take it, without looking up other people, and says when it is on the screens', async () => {
    const user = userEvent.setup();
    const served = serve(readOnly, { groups: outside, todos: [bin, plants] });
    renderRoute(<App />, page);
    await user.click(await screen.findByRole('button', { name: /^.*Empty the bin.*Unassigned/ }));
    expect(await screen.findByText('Yes, until it is done')).toBeInTheDocument();
    expect(screen.queryByText('Column')).not.toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: 'Who' }));
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.click(screen.getByRole('option', { name: /Ada Lovelace/ }));
    await waitFor(() =>
      expect(served.bodies.patchTodo).toEqual([{ expectedVersion: 1, assigneePersonId: fixturePersonId }]),
    );
  });

  it('does not let a member take it away from somebody else', async () => {
    const user = userEvent.setup();
    serve(readOnly, { groups: outside, todos: [general({ ...bin, assignee: grace })] });
    renderRoute(<App />, page);
    await user.click(await screen.findByRole('button', { name: /^.*Empty the bin.*Grace/ }));
    expect(await screen.findByRole('combobox', { name: 'Who' })).toBeDisabled();
  });

  it('lets a group lead give it to anybody on the team', async () => {
    const user = userEvent.setup();
    const served = serve(readOnly, { groups: [{ ...printGroup, isLead: true }], todos: [bin] });
    server.use(
      http.get('*/api/v1/working-groups/people', () =>
        HttpResponse.json({ items: [{ id: otherPersonId, displayName: 'Grace Hopper' }] }),
      ),
    );
    renderRoute(<App />, page);
    await user.click(await screen.findByRole('button', { name: /^.*Empty the bin.*Unassigned/ }));
    await user.type(await screen.findByRole('combobox', { name: 'Who' }), 'Grace');
    await user.click(await screen.findByRole('option', { name: /Grace Hopper/ }));
    await waitFor(() =>
      expect(served.bodies.patchTodo).toEqual([{ expectedVersion: 1, assigneePersonId: otherPersonId }]),
    );
  });

  it('adds one without a date, which only a repeating one needs', async () => {
    const user = userEvent.setup();
    const served = serve(readOnly, { groups: outside, todos: [bin] });
    renderRoute(<App />, page);
    await user.click(await screen.findByRole('button', { name: 'New to-do' }));
    const dialog = await screen.findByRole('dialog', { name: 'New to-do' });
    await user.type(within(dialog).getByLabelText('What needs doing'), 'Sort the scraps');
    await user.selectOptions(within(dialog).getByLabelText('Repeats'), '7');
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Choose a date.')).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('Repeats'), '');
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(served.bodies.createTodo).toEqual([{ title: 'Sort the scraps' }]));
  });
});

describe('working group tasks: review fixes', () => {
  it('counts today in the app time zone just after midnight in Vienna', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      // 22:30 UTC on 30 June is 00:30 on 1 July in Vienna.
      vi.setSystemTime(new Date('2026-06-30T22:30:00Z'));
      expect(todayOn()).toBe('2026-07-01');
      expect(addDays(todayOn(), 7)).toBe('2026-07-08');
    } finally {
      vi.useRealTimers();
    }
  });

  it('offers deleting a ticket and a comment only with working_groups.manage', async () => {
    const user = userEvent.setup();
    const comment: WorkingGroupComment = {
      id: '0192f6f8-743e-7c77-a349-cd07c3e8b001',
      author: grace,
      text: 'Looking into it.',
      internal: false,
      createdAt: '2026-01-02T10:00:00Z',
    };
    serve(readOnly, { comments: [comment] });
    const { unmount } = renderRoute(<App />, printTab);
    await user.click(await screen.findByRole('button', { name: /Printer jams/ }));
    expect(await screen.findByText('Looking into it.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.queryByText('Delete comment')).not.toBeInTheDocument();
    unmount();

    const served = serve(manageToo, { comments: [comment] });
    renderRoute(<App />, printTab);
    await user.click(await screen.findByRole('button', { name: /Printer jams/ }));
    await user.click(await findIconButton('Delete comment'));
    await waitFor(() => expect(served.bodies.deleteComment).toEqual([comment.id]));

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete ticket' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete ticket' }));
    await waitFor(() => expect(served.bodies.deleteTicket).toEqual([inboxTicket.id]));
  });

  it('warns when the ticket list is truncated', async () => {
    serve(readOnly, { truncated: true });
    renderRoute(<App />, printTab);
    expect(await screen.findByText('Older closed tickets are not shown.')).toBeInTheDocument();
  });

  it('says so when someone else changed the state of a ticket', async () => {
    const user = userEvent.setup();
    serve(readOnly);
    server.use(
      http.post('*/api/v1/working-group-tickets/:id/plan', () =>
        HttpResponse.json({ code: 'working_group_task_state', message: 'Conflict' }, { status: 409 }),
      ),
    );
    renderRoute(<App />, printTab);
    await user.click(await screen.findByRole('button', { name: /Printer jams/ }));
    await user.click(await screen.findByRole('button', { name: 'Plan it' }));
    const plan = await screen.findByRole('dialog', { name: 'Plan it' });
    await user.click(within(plan).getByRole('button', { name: 'Plan it' }));
    expect(await within(plan).findByText('This was changed by someone else.')).toBeInTheDocument();
  });
});
