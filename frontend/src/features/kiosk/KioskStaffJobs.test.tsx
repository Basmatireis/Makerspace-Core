import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { TerminalStaffJob, TerminalStaffJobList } from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const staffPin = '246810';
const ids = {
  job: '0192f6f8-743e-7c77-a349-cd07c3e8a950',
  run: '0192f6f8-743e-7c77-a349-cd07c3e8a951',
  recorded: '0192f6f8-743e-7c77-a349-cd07c3e8a952',
  machine: '0192f6f8-743e-7c77-a349-cd07c3e8a953',
  process: '0192f6f8-743e-7c77-a349-cd07c3e8a954',
  material: '0192f6f8-743e-7c77-a349-cd07c3e8a955',
  type: '0192f6f8-743e-7c77-a349-cd07c3e8a956',
  spool: '0192f6f8-743e-7c77-a349-cd07c3e8a957',
  lena: '0192f6f8-743e-7c77-a349-cd07c3e8a958',
  alex: '0192f6f8-743e-7c77-a349-cd07c3e8a959',
};

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

const job: TerminalStaffJob = {
  id: ids.job,
  displayId: 'J-2026-000416',
  title: 'Phone stand',
  notes: null,
  status: 'successful',
  outcome: 'successful',
  version: 3,
  createdAt: hoursAgo(1),
  startedAt: hoursAgo(3),
  durationSeconds: 5400,
  recipient: { personId: ids.lena, displayName: 'Lena Gruber' },
  operator: { personId: ids.alex, displayName: 'Alex Steiner' },
  machine: { id: ids.machine, name: 'Bambu H2D', processId: ids.process, processName: '3D printing' },
  runs: [
    {
      id: ids.run,
      displayId: 'R-2026-000900',
      source: 'manual',
      state: 'finished',
      startedAt: hoursAgo(3),
      endedAt: hoursAgo(1.5),
      durationSeconds: 5400,
      outcome: 'successful',
      fileName: null,
      version: 2,
      usages: [
        {
          materialId: ids.material,
          materialTypeId: ids.type,
          name: 'PLA black',
          materialTypeName: 'PLA',
          ownership: 'makerspace',
          quantity: '64.000',
          unit: 'g',
          spoolId: ids.spool,
          spoolDisplayId: 'S-0135',
        },
      ],
    },
  ],
};

function mockKiosk(list: TerminalStaffJobList) {
  const calls = { created: [] as unknown[], people: [] as string[] };
  server.use(
    http.get('*/api/v1/terminal/context', () =>
      HttpResponse.json({
        deviceId: '0192f6f8-743e-7c77-a349-cd07c3e8a940',
        deviceName: 'Entrance',
        allowTapCheckout: true,
        offerSurveysAtCheckout: false,
        kioskResetSeconds: 60,
        checkInMethods: ['email_code'],
        checkOutMethods: [],
        capabilities: [],
        staffDestination: 'login',
        staffToolsEnabled: true,
        notices: [],
      }),
    ),
    http.get('*/api/v1/terminal/presence', () => HttpResponse.json({ items: [], count: 0 })),
    http.post('*/api/v1/terminal/staff/unlock', () =>
      HttpResponse.json({ expiresAt: new Date(Date.now() + 120_000).toISOString() }),
    ),
    http.get('*/api/v1/terminal/staff/session', () =>
      HttpResponse.json({ expiresAt: new Date(Date.now() + 120_000).toISOString() }),
    ),
    http.post('*/api/v1/terminal/staff/lock', () => new HttpResponse(null, { status: 204 })),
    http.get('*/api/v1/terminal/staff/jobs', () => HttpResponse.json(list)),
    http.get(`*/api/v1/terminal/staff/jobs/${ids.job}`, () => HttpResponse.json(job)),
    http.get('*/api/v1/terminal/staff/people', ({ request }) => {
      const url = new URL(request.url);
      calls.people.push(url.search);
      return HttpResponse.json({
        items: [
          {
            personId: ids.lena,
            displayName: 'Lena Gruber',
            checkedInAt: '2026-12-31T13:20:00Z',
            profileImageUrl: '/lena.jpg',
          },
          { personId: ids.alex, displayName: 'Alex Steiner', lastVisitOn: '2026-11-03' },
        ],
      });
    }),
    http.get('*/api/v1/terminal/staff/machines', () =>
      HttpResponse.json({
        items: [
          {
            id: ids.machine,
            name: 'Bambu H2D',
            processId: ids.process,
            processName: '3D printing',
            availability: 'available',
          },
        ],
      }),
    ),
    http.get(`*/api/v1/terminal/staff/machines/${ids.machine}/materials`, () =>
      HttpResponse.json({
        materials: [
          {
            id: ids.material,
            name: 'PLA black',
            kind: 'filament',
            materialTypeId: ids.type,
            materialTypeName: 'PLA',
            manufacturer: 'Bambu',
            colorName: 'Black',
            colorHex: '#000000',
            storageLocation: 'Shelf A',
            unit: 'g',
            countLabel: null,
            quantity: '2000',
            stockState: 'in_stock',
            packageSize: null,
          },
        ],
        spools: [{ id: ids.spool, displayId: 'S-0135', materialId: ids.material, remainingQuantity: '800' }],
        materialTypes: [{ id: ids.type, name: 'PLA', unit: 'g' }],
      }),
    ),
    http.post('*/api/v1/terminal/staff/jobs', async ({ request }) => {
      calls.created.push(await request.json());
      return HttpResponse.json(job, { status: 201 });
    }),
  );
  return calls;
}

async function openJobsAndRuns(user: ReturnType<typeof userEvent.setup>) {
  renderRoute(<App />, '/kiosk');
  await user.click(await screen.findByRole('button', { name: 'Staff' }));
  for (const digit of staffPin) await user.click(screen.getByRole('button', { name: digit }));
  await user.click(screen.getByRole('button', { name: 'Unlock' }));
  await user.click(await screen.findByRole('button', { name: 'Jobs & runs' }));
}

describe('kiosk jobs and runs', () => {
  it('lists the jobs of this tablet with the runs to claim and opens a job without prices', async () => {
    mockKiosk({
      jobs: [
        {
          id: ids.job,
          displayId: job.displayId,
          title: job.title,
          recipientName: 'Lena Gruber',
          machineName: 'Bambu H2D',
          runCount: 1,
          createdAt: job.createdAt,
        },
      ],
      claimableRuns: [
        {
          id: ids.recorded,
          displayId: 'R-2026-000901',
          fileName: 'benchy.3mf',
          machineName: 'Bambu H2D',
          state: 'running',
          startedAt: hoursAgo(0.5),
          endedAt: null,
          version: 1,
        },
      ],
    });
    const user = userEvent.setup();
    await openJobsAndRuns(user);

    const table = await screen.findByRole('table', { name: 'Jobs created on this tablet' });
    expect(within(table).getByRole('button', { name: 'New job' })).toBeInTheDocument();
    const runRow = within(table).getByText('benchy.3mf').closest('tr')!;
    expect(within(runRow).getByRole('button', { name: 'Claim' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Staff menu' })).toBeInTheDocument();

    const jobRow = within(table).getByText('Phone stand').closest('tr')!;
    await user.click(within(jobRow).getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('heading', { name: 'Phone stand' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit job' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Runs' })).toHaveTextContent('R-2026-000900');
    expect(screen.getByRole('table', { name: 'Material' })).toHaveTextContent('S-0135');
    // The only run of the job cannot be removed, and no price appears anywhere.
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled();
    expect(document.body.textContent).not.toMatch(/€|price/i);
  });

  it('opens New job directly when there is nothing to list and creates the job with one run', async () => {
    const calls = mockKiosk({ jobs: [], claimableRuns: [] });
    const user = userEvent.setup();
    await openJobsAndRuns(user);

    expect(await screen.findByRole('heading', { name: 'Who is it for?' })).toBeInTheDocument();
    // Photo and time tell equal names apart; the role says nothing at the kiosk.
    const lena = (await screen.findByText('Lena Gruber')).closest('tr')!;
    expect(lena).toHaveTextContent(/Here since \d{2}:\d{2}/);
    expect(lena.querySelector('img')).toHaveAttribute('src', '/lena.jpg');
    expect(screen.getByText('Alex Steiner').closest('tr')).toHaveTextContent('Last here on');
    await user.click(screen.getByText('Lena Gruber'));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(await screen.findByText('Alex Steiner'));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(await screen.findByText('Bambu H2D'));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.type(screen.getByLabelText('Title'), 'Phone stand');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    await user.click(await screen.findByText('Already done'));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(await screen.findByText('Succeeded'));
    await user.click(await screen.findByText('PLA black'));
    // Filament from stock needs its spool before the amount can be saved.
    for (const key of ['6', '4', ',', '5']) await user.click(screen.getByRole('button', { name: key }));
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await user.click(screen.getByText('S-0135'));
    await user.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByRole('heading', { name: 'Check and create' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create job' }));
    expect(await screen.findByRole('heading', { name: 'Phone stand' })).toBeInTheDocument();
    await waitFor(() => expect(calls.created).toHaveLength(1));
    expect(calls.created[0]).toMatchObject({
      machineId: ids.machine,
      title: 'Phone stand',
      recipientPersonId: ids.lena,
      operatorPersonId: ids.alex,
      run: {
        durationMinutes: 60,
        outcome: 'successful',
        usage: { source: 'stock', materialId: ids.material, spoolId: ids.spool, quantity: '64.5' },
      },
    });
    // Without a search the people list asks only for those checked in.
    expect(calls.people.every((search) => !search.includes('search='))).toBe(true);
  });
});
