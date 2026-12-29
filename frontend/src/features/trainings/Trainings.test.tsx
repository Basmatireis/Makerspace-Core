import { http, HttpResponse } from 'msw';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type {
  CompetencyCategory,
  SetTrainingRecordRequest,
  Training,
  TrainingRecord,
} from '../../api/generated/models';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture, fixturePersonId, otherPersonId, personFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { CompetencyTags } from './CompetencyTags';

const h2dId = '0192f6f8-743e-7c77-a349-cd07c3e8d001';
const laserId = '0192f6f8-743e-7c77-a349-cd07c3e8d002';
const printingId = '0192f6f8-743e-7c77-a349-cd07c3e8d101';

const records: TrainingRecord[] = [
  {
    trainingId: h2dId,
    trainingName: 'Bambu Lab H2D',
    trainingActive: true,
    status: 'not_trained',
    version: null,
    completedOn: null,
    updatedAt: null,
  },
  {
    trainingId: laserId,
    trainingName: 'Trotec Speedy',
    trainingActive: true,
    status: 'trainer',
    version: 3,
    completedOn: '2026-09-14',
    notes: 'Gave the October session',
    updatedAt: '2026-10-01T00:00:00Z',
  },
];

function serveRecords(personId: string, permissions: PermissionId[], items: TrainingRecord[] = records) {
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get(`*/api/v1/people/${otherPersonId}`, () => HttpResponse.json(personFixture())),
    http.get(`*/api/v1/people/${personId}/training-records`, () => HttpResponse.json({ items })),
  );
}

describe('trainings on the person page', () => {
  it('records a new training from a search', async () => {
    const user = userEvent.setup();
    let body: SetTrainingRecordRequest | undefined;
    serveRecords(otherPersonId, [PermissionId.peoplereadall, PermissionId.training_recordsupdate]);
    server.use(
      http.put(`*/api/v1/people/${otherPersonId}/training-records/${h2dId}`, async ({ request }) => {
        body = (await request.json()) as SetTrainingRecordRequest;
        return HttpResponse.json({ ...records[0], status: body.status, version: 1 });
      }),
    );
    renderRoute(<App />, `/people/${otherPersonId}`);

    // Only what the person has is listed.
    const list = await screen.findByRole('list', { name: 'Trainings' });
    expect(within(list).getByText('Trotec Speedy')).toBeInTheDocument();
    expect(within(list).getByText('Since 14.09.2026 · Gave the October session')).toBeInTheDocument();
    expect(within(list).queryByText('Bambu Lab H2D')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Record training' }));
    await user.click(screen.getByRole('combobox', { name: 'Training' }));
    await user.click(await screen.findByRole('option', { name: 'Bambu Lab H2D' }));
    await waitFor(() => expect(body).toMatchObject({ status: 'trained', notes: null, expectedVersion: null }));
    expect(body?.completedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('changes a status in the list and keeps the date and the notes', async () => {
    const user = userEvent.setup();
    let body: SetTrainingRecordRequest | undefined;
    serveRecords(otherPersonId, [PermissionId.peoplereadall, PermissionId.training_recordsupdate]);
    server.use(
      http.put(`*/api/v1/people/${otherPersonId}/training-records/${laserId}`, async ({ request }) => {
        body = (await request.json()) as SetTrainingRecordRequest;
        return HttpResponse.json({ ...records[1], status: body.status, version: 4 });
      }),
    );
    renderRoute(<App />, `/people/${otherPersonId}`);
    await user.selectOptions(await screen.findByLabelText('Status for Trotec Speedy'), 'trained');
    await waitFor(() =>
      expect(body).toEqual({
        status: 'trained',
        completedOn: '2026-09-14',
        notes: 'Gave the October session',
        expectedVersion: 3,
      }),
    );
  });

  it('asks before removing a training and sends only the version', async () => {
    const user = userEvent.setup();
    let body: SetTrainingRecordRequest | undefined;
    serveRecords(otherPersonId, [PermissionId.peoplereadall, PermissionId.training_recordsupdate]);
    server.use(
      http.put(`*/api/v1/people/${otherPersonId}/training-records/${laserId}`, async ({ request }) => {
        body = (await request.json()) as SetTrainingRecordRequest;
        return HttpResponse.json({ ...records[1], status: 'not_trained', version: null });
      }),
    );
    renderRoute(<App />, `/people/${otherPersonId}`);
    await user.selectOptions(await screen.findByLabelText('Status for Trotec Speedy'), 'not_trained');
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove Trotec Speedy?' });
    expect(body).toBeUndefined();
    await user.click(within(dialog).getByRole('button', { name: 'Remove training' }));
    await waitFor(() => expect(body).toEqual({ status: 'not_trained', expectedVersion: 3 }));
  });

  const expectReadOnly = async () => {
    const list = await screen.findByRole('list', { name: 'Trainings' });
    expect(within(list).getByText('Can train others')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Status for/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record training' })).not.toBeInTheDocument();
  };

  it('shows the card read-only to readers and hides it from others', async () => {
    serveRecords(otherPersonId, [PermissionId.peoplereadall, PermissionId.training_recordsreadall]);
    const { unmount } = renderRoute(<App />, `/people/${otherPersonId}`);
    await expectReadOnly();
    unmount();

    serveRecords(otherPersonId, [PermissionId.peoplereadall, PermissionId.training_recordsreadself]);
    renderRoute(<App />, `/people/${otherPersonId}`);
    expect(await screen.findByRole('form', { name: 'Details' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Trainings' })).not.toBeInTheDocument();
  });

  it('does not offer to change the own status with only the update permission', async () => {
    serveRecords(fixturePersonId, [PermissionId.training_recordsupdate]);
    renderRoute(<App />, '/profile');
    await expectReadOnly();
  });

  it('offers to change the own status with the self permission', async () => {
    serveRecords(fixturePersonId, [PermissionId.training_recordsupdateself]);
    renderRoute(<App />, '/profile');
    expect(await screen.findByLabelText('Status for Trotec Speedy')).toBeEnabled();
  });

  it('does not offer to change others with only the self permission', async () => {
    serveRecords(otherPersonId, [
      PermissionId.peoplereadall,
      PermissionId.training_recordsreadall,
      PermissionId.training_recordsupdateself,
    ]);
    renderRoute(<App />, `/people/${otherPersonId}`);
    await expectReadOnly();
  });
});

describe('trainings settings', () => {
  const category: CompetencyCategory = {
    id: printingId,
    name: '3D printing',
    description: null,
    active: true,
    showOnWebsite: true,
    websiteIcon: null,
    websiteDrawing: null,
    sortOrder: 10,
    trainingCount: 1,
    version: 1,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
  };
  const training: Training = {
    id: h2dId,
    name: 'Bambu Lab H2D',
    description: null,
    active: true,
    sortOrder: 0,
    competencyIds: [printingId],
    processIds: [],
    recordCount: 2,
    version: 1,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
  };

  function serveCatalogue() {
    server.use(
      http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture([PermissionId.trainingsmanage]))),
      http.get('*/api/v1/trainings', () => HttpResponse.json({ items: [training] })),
      http.get('*/api/v1/competency-categories', () => HttpResponse.json({ items: [category] })),
    );
  }

  it('lists trainings with their competencies and blocks deleting trainings with records', async () => {
    const user = userEvent.setup();
    serveCatalogue();
    renderRoute(<App />, '/settings/trainings');
    const table = await screen.findByRole('table');
    const row = within(table).getByText('Bambu Lab H2D').closest('tr')!;
    expect(within(row).getByText('3D printing')).toBeInTheDocument();
    expect(within(row).getByText('2')).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Actions for Bambu Lab H2D' }));
    // jsdom never positions the floating menu: it stays visibility: hidden and its items have no accessible name.
    const items = await screen.findAllByRole('menuitem', { hidden: true });
    expect(items.find((item) => item.textContent === 'Delete')).toBeDisabled();
  });

  it('adds a competency', async () => {
    const user = userEvent.setup();
    let body: unknown;
    serveCatalogue();
    server.use(
      http.post('*/api/v1/competency-categories', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...category, id: '0192f6f8-743e-7c77-a349-cd07c3e8d102', name: 'Electronics' });
      }),
    );
    renderRoute(<App />, '/settings/trainings?tab=competencies');
    await user.click(await screen.findByRole('button', { name: 'Add competency' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Public label'), '  Electronics ');
    await user.click(within(dialog).getByRole('switch', { name: /Show on website/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(body).toEqual({
        name: 'Electronics',
        description: null,
        active: true,
        showOnWebsite: false,
        websiteIcon: null,
        websiteDrawing: null,
        sortOrder: 0,
      }),
    );
  });

  it('suggests icon and drawing from the name and lets staff choose others', async () => {
    const user = userEvent.setup();
    let body: unknown;
    serveCatalogue();
    server.use(
      http.patch('*/api/v1/competency-categories/:id', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(category);
      }),
    );
    renderRoute(<App />, '/settings/trainings?tab=competencies');
    await user.click(await screen.findByRole('button', { name: 'Actions for 3D printing' }));
    const items = await screen.findAllByRole('menuitem', { hidden: true });
    await user.click(items.find((item) => item.textContent === 'Edit')!);
    const dialog = await screen.findByRole('dialog');
    const icon = within(dialog).getByRole('group', { name: 'Icon' });
    const drawing = within(dialog).getByRole('group', { name: 'Drawing' });
    expect(within(icon).getByText('Suggested from the name')).toBeInTheDocument();
    expect(within(drawing).getByText('3D printer')).toBeInTheDocument();

    const name = within(dialog).getByLabelText('Public label');
    await user.clear(name);
    await user.type(name, 'Sticken');
    expect(within(icon).getByText('Needle and thread')).toBeInTheDocument();
    expect(within(drawing).getByText('Embroidery machine')).toBeInTheDocument();

    await user.click(within(drawing).getByRole('button', { name: 'Change drawing' }));
    await user.click(within(dialog).getByRole('radio', { name: 'Embroidery machine, small' }));
    expect(within(drawing).getByText('Chosen')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(body).toMatchObject({ websiteIcon: null, websiteDrawing: 'embroidery_machine_small', expectedVersion: 1 }),
    );
  });

  it('is reachable only with trainings.manage', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(currentUserFixture([PermissionId.training_recordsupdate, PermissionId.open_daysmanage])),
      ),
    );
    renderRoute(<App />, '/settings/trainings');
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });
});

describe('competency tags', () => {
  const many = ['3D printing', 'Laser cutting', 'Electronics', 'A very long competency name that wraps'].map(
    (label, index) => ({ id: `0192f6f8-743e-7c77-a349-cd07c3e8d20${index}`, label }),
  );

  it('renders nothing without competencies', () => {
    const { container } = render(<CompetencyTags competencies={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the first entries and the rest as +N', () => {
    render(<CompetencyTags competencies={many} limit={2} />);
    expect(screen.getByText('3D printing')).toBeInTheDocument();
    expect(screen.getByText('Laser cutting')).toBeInTheDocument();
    expect(screen.queryByText('Electronics')).not.toBeInTheDocument();
    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.getByTitle('Electronics, A very long competency name that wraps')).toBeInTheDocument();
  });
});
