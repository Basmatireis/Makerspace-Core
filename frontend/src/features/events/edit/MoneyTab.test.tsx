import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { PermissionId } from '../../../api/generated/models';
import type { EventMoney, WorkingGroupProject } from '../../../api/generated/models';
import { App } from '../../../app/App';
import { currentUserFixture } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/server';
import { groupSummary, pid, printId, project, purchase, woodId } from '../../workinggroups/financeTestFixtures';
import { eventFixture, eventId, participationFixture } from '../testData';

const organizer = [
  PermissionId.eventsread,
  PermissionId.eventsmanage,
  PermissionId.working_groupsread,
  PermissionId.working_groupsmanage,
  PermissionId.working_group_financesmanage,
];

const noMoney: EventMoney = {
  workingGroupId: null,
  workingGroupName: '',
  budgetSource: 'shared',
  budgetGroupId: null,
  budgetName: '',
  projectRequestNeeded: true,
  hasProject: false,
  project: null,
  canManage: true,
};

function openMoney(over: Partial<EventMoney> = {}, projects: WorkingGroupProject[] = [], search = '') {
  const saved: unknown[] = [];
  const linked: { path: string; body: unknown }[] = [];
  let money: EventMoney = { ...noMoney, ...over };
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(organizer))),
    http.get(`*/api/v1/events/${eventId}`, () => HttpResponse.json(eventFixture())),
    http.get(`*/api/v1/events/${eventId}/money`, () => HttpResponse.json(money)),
    http.put(`*/api/v1/events/${eventId}/money`, async ({ request }) => {
      const body = (await request.json()) as Partial<EventMoney>;
      saved.push(body);
      money = { ...money, workingGroupId: body.workingGroupId, projectRequestNeeded: !!body.projectRequestNeeded };
      return HttpResponse.json(money);
    }),
    http.get(`*/api/v1/events/${eventId}/participation`, () => HttpResponse.json(participationFixture())),
    http.get(`*/api/v1/events/${eventId}/:list`, () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/working-groups', () =>
      HttpResponse.json({
        items: [groupSummary(printId, 'Printing', true), groupSummary(woodId, 'Woodworking', false)],
      }),
    ),
    http.get('*/api/v1/working-group-finance-rules', () =>
      HttpResponse.json({ projectThreshold: '100.00', offersThreshold: '500.00', projectRequests: [], version: 1 }),
    ),
    http.get('*/api/v1/working-group-projects', () => HttpResponse.json({ items: projects })),
    http.put('*/api/v1/working-group-projects/:id/event', async ({ request, params }) => {
      linked.push({ path: String(params.id), body: await request.json() });
      return HttpResponse.json(projects[0]);
    }),
    http.get('*/api/v1/working-group-purchases', () =>
      HttpResponse.json({
        items: [
          purchase(1, { item: 'Drinks', projectId: pid(20) }),
          purchase(2, { item: 'Unrelated spool', projectId: null }),
        ],
      }),
    ),
  );
  renderRoute(<App />, `/events/${eventId}?tab=money${search}`);
  return { saved, linked };
}

describe('Money tab of an event', () => {
  it('chooses the group and says that no project request is needed', async () => {
    const user = userEvent.setup();
    const { saved } = openMoney();

    await screen.findAllByRole('option', { name: 'Woodworking' });
    await user.selectOptions(screen.getByLabelText('Working group'), 'Woodworking');
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({ workingGroupId: woodId, projectRequestNeeded: true });

    await user.click(screen.getByRole('button', { name: 'Not needed' }));
    expect(await screen.findByText('This event needs no project request.')).toBeInTheDocument();
    expect(saved[1]).toMatchObject({ workingGroupId: woodId, projectRequestNeeded: false });
    expect(screen.getByRole('button', { name: 'It needs one after all' })).toBeInTheDocument();
  });

  it('links an existing project that has no event yet', async () => {
    const user = userEvent.setup();
    const free = project(20, { title: 'Summer party' });
    const { linked } = openMoney({}, [free, project(21, { title: 'Old party', status: 'completed' })]);

    await user.click(await screen.findByRole('button', { name: 'Link an existing one' }));
    const select = screen.getByLabelText('Project');
    expect(within(select).queryByText(/Old party/)).not.toBeInTheDocument();
    await user.selectOptions(select, free.id);
    await waitFor(() => expect(linked).toEqual([{ path: free.id, body: { expectedVersion: free.version, eventId } }]));
  });

  it('opens the project request at once after the event was created with one', async () => {
    openMoney({ workingGroupId: printId, workingGroupName: 'Printing' }, [], '&request=new');

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByDisplayValue(eventFixture().name)).toBeInTheDocument();
  });

  it('shows the linked project with its budget and only its own purchases', async () => {
    const running = project(20, { title: 'Summer party', status: 'running', wirefNumber: 'PA-77' });
    openMoney({ hasProject: true, project: running, budgetSource: 'group', budgetGroupId: printId }, [running]);

    expect(await screen.findByText('Summer party')).toBeInTheDocument();
    expect(screen.getByText('PA-77')).toBeInTheDocument();
    expect(screen.getByText('Comes from the project request.')).toBeInTheDocument();
    expect(await screen.findByText('Drinks')).toBeInTheDocument();
    expect(screen.queryByText('Unrelated spool')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start a project request' })).not.toBeInTheDocument();
  });

  it('does not reveal a project the person may not see', async () => {
    openMoney({ hasProject: true, canManage: false });

    expect(await screen.findByText(/only its working group and management can open it/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unlink' })).not.toBeInTheDocument();
  });
});
