import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type {
  DetachMachineRunRequest,
  Material,
  SetMachineJobPriceAdjustmentRequest,
  UpdateMachineRunRequest,
  VersionRequest,
  WorkItem,
} from '../../api/generated/models';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import {
  customer as jobCustomer,
  ids,
  iso,
  jobFixture,
  machine,
  manualRun,
  needsOutcomeJob,
  recordedRun,
  runningJob,
  unassignedItem,
  usage,
  workItem,
} from '../../test/machineRuns';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

vi.mock('@carbon/charts-react', () => ({
  LineChart: () => <div data-testid="line-chart" />,
  SimpleBarChart: () => <div data-testid="bar-chart" />,
}));

const {
  machine: machineId,
  material: materialId,
  job: jobId,
  recordedRun: recordedRunId,
  manualRun: manualRunId,
} = ids;

const material: Material = {
  id: materialId,
  displayId: 'A-0001',
  name: 'PLA Black',
  materialTypeCode: 'PLA',
  machineUse: true,
  prices: [],
  attention: [],
  kind: 'filament',
  materialTypeId: '0192f6f8-743e-7c77-a349-cd07c3e8e001',
  materialTypeName: 'PLA',
  colorName: 'Black',
  colorHex: '#1A1A1A',
  unit: 'g',
  dimension: 'mass',
  active: true,
  lowStockThreshold: '500',
  quantity: '8420',
  assignedQuantity: '0',
  unassignedQuantity: '8420',
  averageUnitCost: '0.018',
  lastPurchase: null,
  inventoryValue: '151.56',
  stockState: 'in_stock',
  inventoryVersion: 7,
  recentConsumption: '2140',
  version: 2,
  createdAt: '2026-08-01T00:00:00Z',
  updatedAt: '2026-09-15T11:26:00Z',
};

const as = (...permissions: PermissionId[]) =>
  http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions)));
const noUnassignedRuns = http.get('*/api/v1/machine-runs', () =>
  HttpResponse.json({ items: [], page: 1, pageSize: 100, total: 0 }),
);
// Carbon's icon-only overflow trigger is named by an aria-hidden tooltip that jsdom does not resolve, so find it by class.
const overflowButton = () => document.querySelector<HTMLButtonElement>('.page-header__actions .cds--overflow-menu')!;
const orderAssociation = (orderId: string | null = null) =>
  http.get(`*/api/v1/machine-jobs/${jobId}/order-association`, () =>
    HttpResponse.json({ orderId, orderReference: orderId ? 'O-2026-0004' : null, sourceChanged: false }),
  );

/** Opens the overflow menu in the table row of a run and clicks one of its actions. */
/** The actions menu of the selected run, in its properties next to the runs table. */
const runMenu = () =>
  screen.getByRole('region', { name: 'Run properties' }).querySelector<HTMLButtonElement>('.cds--overflow-menu')!;

const recordedRowOf = (runs: HTMLElement) => within(runs).getByRole('link', { name: 'RN-2026-000007' }).closest('tr')!;

async function runAction(user: ReturnType<typeof userEvent.setup>, runDisplayId: string, action: string) {
  // The run's actions are in the properties next to the table once the run is selected.
  const runs = await screen.findByRole('table', { name: 'Runs' }, { timeout: 5000 });
  await user.click(within(runs).getByRole('link', { name: runDisplayId }).closest('tr')!);
  await user.click(runMenu());
  await user.click(await screen.findByText(action));
}

const jobItem = workItem({
  fileName: 'gearbox_housing_v3.gcode',
  source: 'recorded',
  startedAt: '2026-09-15T08:12:00Z',
  runCount: 2,
});
const runItem = unassignedItem();

describe('Jobs page', () => {
  /** The table asks for job statuses, the strip above it for unassigned runs. */
  const workItems = (jobs: WorkItem[], runs: WorkItem[], requests: URL[] = []) =>
    http.get('*/api/v1/machine-logbook/work-items', ({ request }) => {
      const url = new URL(request.url);
      const strip = url.searchParams.getAll('status').includes('unassigned');
      if (!strip) requests.push(url);
      const items = strip ? runs : jobs;
      return HttpResponse.json({ items, page: 1, pageSize: 25, total: items.length });
    });

  it('lists jobs only, with the unassigned runs in the strip above, and reads search and filters from the URL', async () => {
    const requests: URL[] = [];
    server.use(as(PermissionId.machine_jobsread), workItems([jobItem], [runItem], requests));
    renderRoute(<App />, '/workshop/jobs?status=finished&outcome=successful&q=bracket');
    const table = await screen.findByRole('table', { name: 'Jobs' }, { timeout: 5000 });
    await waitFor(() => expect(requests).not.toHaveLength(0));
    expect(requests[0].searchParams.getAll('status')).toEqual(['successful']);
    expect(requests[0].searchParams.get('search')).toBe('bracket');
    expect(requests[0].searchParams.get('sort')).toBe('startedAt');
    expect(requests[0].searchParams.get('direction')).toBe('desc');
    expect(await within(table).findByRole('link', { name: 'Gearbox housing' })).toHaveAttribute(
      'href',
      `/workshop/jobs/${jobId}`,
    );
    expect(within(table).getByText('Not billed')).toBeInTheDocument();
    expect(within(table).queryByText('bracket_v2.gcode')).not.toBeInTheDocument();
    const strip = await screen.findByRole('region', { name: 'Reported by machines, not assigned' });
    expect(within(strip).getByText('bracket_v2.gcode')).toBeInTheDocument();
    expect(within(strip).queryByRole('button', { name: 'Claim' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New job' })).not.toBeInTheDocument();
  });

  it('shows Nothing to bill in the billing column and offers it as a billing filter', async () => {
    const requests: URL[] = [];
    server.use(
      as(PermissionId.machine_jobsread),
      workItems([workItem({ effectivePrice: '0.00', billing: { state: 'nothing_to_bill' } })], [], requests),
    );
    renderRoute(<App />, '/workshop/jobs?billing=nothing_to_bill');
    const table = await screen.findByRole('table', { name: 'Jobs' }, { timeout: 5000 });
    await waitFor(() => expect(requests).not.toHaveLength(0));
    expect(requests[0].searchParams.getAll('billing')).toEqual(['nothing_to_bill']);
    const cell = await within(table).findByText('Nothing to bill');
    expect(cell).not.toHaveClass('jobs-error-text');
    expect(within(table).queryByText('Not billed')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Billing' })).toHaveValue('Nothing to bill');
  });

  it('deletes an unassigned run from the strip only with machine_jobs.delete', async () => {
    let body: unknown;
    const run = recordedRun({ usages: [] });
    server.use(
      as(PermissionId.machine_jobsread, PermissionId.machine_jobsdelete),
      workItems([], [runItem]),
      http.get(`*/api/v1/machine-runs/${recordedRunId}`, () => HttpResponse.json(run)),
      http.delete(`*/api/v1/machine-runs/${recordedRunId}`, async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/workshop/jobs');
    const strip = await screen.findByRole('region', { name: 'Reported by machines, not assigned' }, { timeout: 5000 });
    await user.click(strip.querySelector<HTMLButtonElement>('.jobs-strip__actions .cds--btn--icon-only')!);
    const dialog = await screen.findByRole('alertdialog');
    await user.click(await within(dialog).findByRole('button', { name: 'Delete run' }));
    await waitFor(() => expect(body).toEqual({ expectedVersion: run.version, reverseConsumption: false }));
  });

  it('offers no delete in the strip without machine_jobs.delete', async () => {
    server.use(as(PermissionId.machine_jobsread), workItems([], [runItem]));
    renderRoute(<App />, '/workshop/jobs');
    const strip = await screen.findByRole('region', { name: 'Reported by machines, not assigned' }, { timeout: 5000 });
    expect(strip.querySelector('.jobs-strip__actions .cds--btn--icon-only')).toBeNull();
  });

  it('maps the status, period and billing filters to server parameters and sorts on the server', async () => {
    const requests: URL[] = [];
    server.use(as(PermissionId.machine_jobsread), workItems([jobItem], [], requests));
    const user = userEvent.setup();
    renderRoute(
      <App />,
      '/workshop/jobs?status=running&period=custom&from=2026-11-01&to=2026-11-03&billing=order_outdated',
    );
    const table = await screen.findByRole('table', { name: 'Jobs' }, { timeout: 5000 });
    expect(requests[0].searchParams.getAll('status')).toEqual(['running']);
    // Whole days in the makerspace's time zone; the end is the start of the next day.
    expect(requests[0].searchParams.get('from')).toBe('2026-10-31T23:00:00.000Z');
    expect(requests[0].searchParams.get('to')).toBe('2026-11-03T23:00:00.000Z');
    expect(requests[0].searchParams.getAll('billing')).toEqual(['order_outdated']);
    await user.click(within(table).getByRole('button', { name: /Recipient/ }));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('sort')).toBe('customer'));
    expect(requests.at(-1)?.searchParams.get('direction')).toBe('asc');
  });

  it('takes several values per filter from a link of the statistics', async () => {
    const other = '0192f6f8-743e-7c77-a349-cd07c3e8b099';
    let params = new URLSearchParams();
    server.use(
      as(PermissionId.machine_jobsread, PermissionId.ordersread),
      noUnassignedRuns,
      http.get('*/api/v1/machine-logbook/work-items', ({ request }) => {
        const asked = new URL(request.url).searchParams;
        // The strip of unassigned runs asks the same operation.
        if (!asked.getAll('status').includes('unassigned')) params = asked;
        return HttpResponse.json({ items: [jobItem], page: 1, pageSize: 20, total: 1 });
      }),
    );
    renderRoute(
      <App />,
      `/workshop/jobs?outcome=failed,partial_failure&machine=${machineId},${other}&article=${materialId}&group=External%252C%20other,Members&unpaid=yes`,
    );
    await screen.findByRole('table', { name: 'Jobs' }, { timeout: 5000 });
    expect(params.getAll('status')).toEqual(['partial_failure', 'failed']);
    expect(params.getAll('machineId')).toEqual([machineId, other]);
    expect(params.getAll('materialId')).toEqual([materialId]);
    expect(params.getAll('pricingGroup')).toEqual(['External, other', 'Members']);
    expect(params.get('unpaid')).toBe('true');
    expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveValue('2 selected');
    expect(screen.getByRole('combobox', { name: 'Payment' })).toHaveValue('Not paid');
  });

  it('shows the empty state and offers New job only with machine_jobs.create', async () => {
    server.use(
      as(PermissionId.machine_jobsread, PermissionId.machine_jobscreate),
      http.get('*/api/v1/machine-logbook/work-items', () =>
        HttpResponse.json({ items: [], page: 1, pageSize: 10, total: 0 }),
      ),
    );
    renderRoute(<App />, '/workshop/jobs');
    expect(await screen.findByText('No jobs yet', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'New job' }).length).toBeGreaterThan(0);
  });
});

const tooltipText = (button: HTMLElement) =>
  document.getElementById(button.getAttribute('aria-labelledby') ?? '')?.textContent ?? '';

describe('Job detail page', () => {
  const editor = [PermissionId.machine_jobsread, PermissionId.machine_jobsedit] as const;

  it('lists one line per run and shows the source and machine labels of the selected run in its properties', async () => {
    const recorded = recordedRun({
      job: { id: jobId, displayId: 'J-2026-000001', title: 'Gearbox housing' },
      startedAt: iso(-100),
      endedAt: iso(-40),
      durationSeconds: 3600,
      usages: [usage({ id: ids.otherJob, quantity: '42.000', materialName: 'PETG Grey' })],
      usagesFromMachine: true,
      hiddenFromSignage: false,
    });
    const replaced = manualRun({
      id: ids.otherJob,
      displayId: 'RN-2026-000002',
      state: 'replaced',
      outcome: null,
      usages: [],
    });
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () =>
        HttpResponse.json(jobFixture({ runs: [manualRun(), recorded, replaced] })),
      ),
      noUnassignedRuns,
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    const table = await screen.findByRole('table', { name: 'Runs' }, { timeout: 5000 });
    // One line per run: the run ID, one status, start and runtime; source, end and material are in the properties.
    const headers = [...table.querySelectorAll('thead th')].map((node) => node.textContent);
    expect(headers).toEqual(['Run', 'Status', 'Start', 'Runtime', 'Needs attention']);
    expect(table.querySelector('input[type="radio"]')).toBeNull();
    const manualRow = within(table).getByRole('link', { name: 'RN-2026-000001' }).closest('tr')!;
    expect(within(manualRow).getByText('Successful')).toBeInTheDocument();
    expect(within(manualRow).queryByText('Finished')).not.toBeInTheDocument();
    expect(within(manualRow).queryByText('183 g PLA Black')).not.toBeInTheDocument();
    expect(within(manualRow).queryByText('Manual')).not.toBeInTheDocument();
    expect(manualRow.querySelector('.mj-tag-trigger')).toBeNull();
    const recordedRow = within(table).getByRole('link', { name: 'RN-2026-000007' }).closest('tr')!;
    expect(recordedRow.querySelector('a')).toHaveAttribute('href', `/workshop/jobs/runs/${recordedRunId}`);
    expect(within(recordedRow).queryByText('Recorded')).not.toBeInTheDocument();
    expect(within(recordedRow).queryByText('From machine')).not.toBeInTheDocument();
    expect(within(recordedRow).queryByText('Gearbox housing v3')).not.toBeInTheDocument();
    expect(recordedRow.querySelector('.cds--overflow-menu')).toBeNull();
    // An outcome the machine reported says so in a tooltip on the outcome tag.
    const outcome = recordedRow.querySelector<HTMLElement>('.mj-tag-trigger')!;
    expect(outcome).toHaveAccessibleName('Successful');
    expect(document.getElementById(outcome.getAttribute('aria-describedby') ?? '')).toHaveTextContent(
      'Reported by the machine',
    );
    // The latest run is selected; its properties name the source and what the machine reported.
    const properties = screen.getByRole('region', { name: 'Run properties' });
    expect(recordedRow).toHaveAttribute('aria-current', 'true');
    expect(manualRow).not.toHaveAttribute('aria-current');
    expect(within(properties).getByText('Recorded via Bambu LAN')).toBeInTheDocument();
    expect(within(properties).getByText('Successful', { selector: 'dd' })).toBeInTheDocument();
    expect(within(properties).getByText('42 g PETG Grey')).toBeInTheDocument();
    expect(within(properties).getAllByText('from machine')).toHaveLength(2);
    // A click on the row, or Enter on the focused row, selects it.
    await user.click(manualRow);
    expect(within(properties).getByText('Manual run')).toBeInTheDocument();
    expect(within(properties).getByText('183 g PLA Black')).toBeInTheDocument();
    // A manual run keeps the preview stage, saying why it stays empty.
    expect(within(properties).getByText('A manual run has no print file or timelapse.')).toBeInTheDocument();
    recordedRow.focus();
    await user.keyboard('{Enter}');
    expect(within(properties).getByText('Recorded via Bambu LAN')).toBeInTheDocument();
    expect(recordedRow).toHaveAttribute('aria-current', 'true');
    // The replaced run is history: hidden until asked for, and then muted with a Replaced tag.
    expect(within(table).queryByText('RN-2026-000002')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show replaced runs (1)' }));
    const replacedRow = within(table).getByRole('link', { name: 'RN-2026-000002' }).closest('tr')!;
    expect(replacedRow).toHaveClass('mj-run-row--replaced');
    expect(within(replacedRow).getByText('Replaced')).toBeInTheDocument();
    expect(replacedRow.querySelector('.cds--overflow-menu')).toBeNull();
    // Facts: six tiles; the runtime is the sum of the runs that count, the replaced one is not included.
    const labels = [...document.querySelectorAll('.fact-tiles dt')].map((node) => node.textContent);
    expect(labels).toEqual(['Started', 'Material', 'Outcome', 'Recipient', 'Operator', 'Machine']);
    expect(screen.getByText('Started', { selector: '.fact-tiles dt' }).parentElement).toHaveTextContent(
      /2 h 30 min · 1 replaced/,
    );
  });

  it('flags a run whose material needs someone at the end of its line, with the reason in a tooltip', async () => {
    const recorded = recordedRun({
      job: { id: jobId, displayId: 'J-2026-000001', title: 'Gearbox housing' },
      usages: [],
      consumptionStatus: { state: 'pending', reason: 'artifact_on_internal_storage', detail: null },
    });
    const early = recordedRun({
      id: ids.otherJob,
      displayId: 'RN-2026-000008',
      job: { id: jobId, displayId: 'J-2026-000001', title: 'Gearbox housing' },
      usages: [],
      outcome: 'cancelled',
      consumptionStatus: { state: 'missing', reason: 'cancelled_before_first_layer', detail: null },
    });
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture({ runs: [recorded, early] }))),
      noUnassignedRuns,
    );
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    const table = await screen.findByRole('table', { name: 'Runs' }, { timeout: 5000 });
    const row = within(table).getByRole('link', { name: 'RN-2026-000007' }).closest('tr')!;
    const flag = row.querySelector<HTMLElement>('.attention-flag')!;
    expect(flag).not.toBeNull();
    expect(tooltipText(flag)).toMatch(/Print file on the printer’s internal storage\..*Upload it on the run page/);
    flag.focus();
    expect(flag).toHaveFocus();
    // A print cancelled before its first layer used no filament: nothing to flag.
    const earlyRow = within(table).getByRole('link', { name: 'RN-2026-000008' }).closest('tr')!;
    expect(earlyRow.querySelector('.attention-flag')).toBeNull();
  });

  it('shows a running manual run and cancels it with the version of the run', async () => {
    let cancelled: VersionRequest | undefined;
    const job = runningJob();
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(job)),
      noUnassignedRuns,
      http.post(`*/api/v1/machine-runs/${manualRunId}/cancellation`, async ({ request }) => {
        cancelled = (await request.json()) as VersionRequest;
        return HttpResponse.json(jobFixture({ outcome: 'cancelled', status: 'cancelled' }));
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    expect(await screen.findByRole('heading', { name: 'Gearbox housing' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Run progress' })).toBeInTheDocument();
    expect(screen.getByText('Not yet')).toBeInTheDocument();
    expect(screen.queryByText(jobId)).not.toBeInTheDocument();

    await runAction(user, 'RN-2026-000001', 'Cancel run');
    const dialog = await screen.findByRole('alertdialog');
    expect(cancelled).toBeUndefined();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel run' }));
    await waitFor(() => expect(cancelled).toEqual({ expectedVersion: 2 }));
    expect(await screen.findByText('Run cancelled')).toBeInTheDocument();
  });

  it('hides run and edit actions from a reader', async () => {
    server.use(
      as(PermissionId.machine_jobsread),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(needsOutcomeJob())),
    );
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    expect(await screen.findByRole('heading', { name: 'Gearbox housing' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Outcome not recorded yet')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Runs' })).toBeInTheDocument();
    expect(screen.queryByText('Record the outcome')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit job' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add run' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Attach recorded run' })).not.toBeInTheDocument();
    expect(document.querySelector('tbody .cds--overflow-menu')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More job actions' })).not.toBeInTheDocument();
    expect(screen.queryByText('Order')).not.toBeInTheDocument();
  });

  it('records the outcome of every run that has ended without one', async () => {
    const second = manualRun({
      id: ids.otherJob,
      displayId: 'RN-2026-000002',
      outcome: null,
      version: 4,
      startedAt: iso(-60),
      endedAt: iso(-10),
      durationSeconds: 3000,
    });
    const job = jobFixture({
      runs: [manualRun({ outcome: null }), second],
      outcome: 'unknown',
      status: 'needs_outcome',
    });
    const updates: { id: string; body: UpdateMachineRunRequest }[] = [];
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(job)),
      noUnassignedRuns,
      http.patch('*/api/v1/machine-runs/:runId', async ({ request, params }) => {
        updates.push({ id: String(params.runId), body: (await request.json()) as UpdateMachineRunRequest });
        return HttpResponse.json({ run: manualRun({ outcome: 'failed' }), job });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    expect(await screen.findByText('Record the outcome')).toBeInTheDocument();
    expect(screen.getByText('2 runs of this job have ended. How did each one go?')).toBeInTheDocument();
    const saveButtons = screen.getAllByRole('button', { name: 'Save outcome' });
    expect(saveButtons).toHaveLength(2);
    expect(saveButtons[0]).toBeDisabled();
    // Each run is recorded on its own.
    await user.selectOptions(screen.getByLabelText('Outcome of RN-2026-000002'), 'failed');
    await user.click(screen.getAllByRole('button', { name: 'Save outcome' })[1]);
    await waitFor(() =>
      expect(updates).toEqual([{ id: ids.otherJob, body: { outcome: 'failed', expectedVersion: 4 } }]),
    );
    expect(await screen.findByText('Outcome recorded')).toBeInTheDocument();
  });

  it('detaches the only recorded run of a job and explains the manual copy', async () => {
    let detached: DetachMachineRunRequest | undefined;
    const recorded = recordedRun({
      job: { id: jobId, displayId: 'J-2026-000001', title: 'Gearbox housing' },
      usagesFromMachine: true,
      hiddenFromSignage: false,
      usages: [usage()],
    });
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () =>
        HttpResponse.json(jobFixture({ runs: [recorded], startedAt: recorded.startedAt })),
      ),
      noUnassignedRuns,
      http.delete(`*/api/v1/machine-runs/${recordedRunId}/job`, async ({ request }) => {
        detached = (await request.json()) as DetachMachineRunRequest;
        return HttpResponse.json(jobFixture());
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    await runAction(user, 'RN-2026-000007', 'Detach from job');
    const dialog = await screen.findByRole('alertdialog');
    expect(
      within(dialog).getByText(/gets a manual run with the same start, end and outcome, but without material/),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Detach' }));
    await waitFor(() => expect(detached).toEqual({ expectedJobVersion: 3 }));
    expect(await screen.findByText('Run detached')).toBeInTheDocument();
  });

  it('offers Delete run for a manual run with edit access only, and hides it for recorded runs without machine_jobs.delete', async () => {
    const recorded = recordedRun({
      job: { id: jobId, displayId: 'J-2026-000001', title: 'Gearbox housing' },
      usagesFromMachine: true,
      hiddenFromSignage: false,
    });
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () =>
        HttpResponse.json(jobFixture({ runs: [manualRun(), recorded] })),
      ),
      noUnassignedRuns,
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    const runs = await screen.findByRole('table', { name: 'Runs' }, { timeout: 5000 });
    await user.click(within(runs).getByRole('link', { name: 'RN-2026-000001' }).closest('tr')!);
    await user.click(runMenu());
    expect(await screen.findByText('Delete run')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(recordedRowOf(runs));
    await user.click(runMenu());
    expect(await screen.findByText('Detach from job')).toBeInTheDocument();
    expect(screen.queryByText('Delete run')).not.toBeInTheDocument();
    expect(screen.queryByText('Delete job')).not.toBeInTheDocument();
  });

  it('requires an explicit consumption choice and sends it when a manual run is deleted', async () => {
    let removed: unknown;
    const second = manualRun({
      id: ids.otherJob,
      displayId: 'RN-2026-000002',
      version: 6,
      usages: [usage({ spoolDisplayId: 'SP-0001' })],
    });
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture({ runs: [manualRun(), second] }))),
      noUnassignedRuns,
      http.delete(`*/api/v1/machine-runs/${ids.otherJob}`, async ({ request }) => {
        removed = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    await runAction(user, 'RN-2026-000002', 'Delete run');
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Delete run' });
    expect(
      within(dialog).getByRole('radio', { name: 'Reverse consumption (183 g back to SP-0001)' }),
    ).not.toBeChecked();
    expect(within(dialog).getByRole('radio', { name: 'Keep consumption' })).not.toBeChecked();
    expect(confirm).toBeDisabled();
    await user.click(within(dialog).getByRole('radio', { name: 'Keep consumption' }));
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    await waitFor(() => expect(removed).toEqual({ expectedVersion: 6, reverseConsumption: false }));
    expect(await screen.findByText('Run deleted')).toBeInTheDocument();
  });

  it('omits the consumption choice when the run booked no material', async () => {
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () =>
        HttpResponse.json(
          jobFixture({ runs: [manualRun(), manualRun({ id: ids.otherJob, displayId: 'RN-2026-000002', usages: [] })] }),
        ),
      ),
      noUnassignedRuns,
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    await runAction(user, 'RN-2026-000002', 'Delete run');
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Delete run' })).toBeEnabled();
  });

  it('explains the last run and offers Delete job instead only with machine_jobs.delete', async () => {
    server.use(
      as(...editor, PermissionId.machine_jobsdelete),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
      orderAssociation(null),
      noUnassignedRuns,
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    await runAction(user, 'RN-2026-000001', 'Delete run');
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('This is the last run of its job')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Delete run' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Delete job instead' }));
    expect(await screen.findByText('Delete this job?')).toBeInTheDocument();
  });

  it('shows no Delete job instead without machine_jobs.delete', async () => {
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
      noUnassignedRuns,
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    await runAction(user, 'RN-2026-000001', 'Delete run');
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('This is the last run of its job')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Delete job instead' })).not.toBeInTheDocument();
  });

  it('treats a last_run answer from the server like the last run', async () => {
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () =>
        HttpResponse.json(
          jobFixture({ runs: [manualRun(), manualRun({ id: ids.otherJob, displayId: 'RN-2026-000002', usages: [] })] }),
        ),
      ),
      noUnassignedRuns,
      http.delete(`*/api/v1/machine-runs/${ids.otherJob}`, () =>
        HttpResponse.json({ code: 'last_run', message: 'last run' }, { status: 409 }),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    await runAction(user, 'RN-2026-000002', 'Delete run');
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete run' }));
    expect(await within(dialog).findByText('This is the last run of its job')).toBeInTheDocument();
  });

  it('shows Delete job only with machine_jobs.delete', async () => {
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
      noUnassignedRuns,
    );
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    await screen.findByRole('table', { name: 'Runs' }, { timeout: 5000 });
    expect(document.querySelector('.page-header__actions .cds--overflow-menu')).toBeNull();
    expect(screen.queryByText('Delete job')).not.toBeInTheDocument();
  });

  describe('delete job dialog', () => {
    const deleter = [...editor, PermissionId.machine_jobsdelete, PermissionId.ordersread] as const;
    const recorded = () =>
      recordedRun({
        job: { id: jobId, displayId: 'J-2026-000001', title: 'Gearbox housing' },
        usagesFromMachine: true,
        hiddenFromSignage: false,
        usages: [usage({ id: ids.otherJob, quantity: '40.000', spoolDisplayId: 'SP-0002' })],
      });
    const jobWithBoth = () => jobFixture({ runs: [manualRun(), recorded()] });

    it('requires the consumption choice, deletes recorded runs by default and sends the payload', async () => {
      let body: unknown;
      server.use(
        as(...deleter),
        http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobWithBoth())),
        orderAssociation(null),
        noUnassignedRuns,
        http.delete(`*/api/v1/machine-jobs/${jobId}`, async ({ request }) => {
          body = await request.json();
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const user = userEvent.setup();
      renderRoute(<App />, `/workshop/jobs/${jobId}`);
      await screen.findByRole('table', { name: 'Runs' }, { timeout: 5000 });
      await user.click(overflowButton());
      await user.click(await screen.findByText('Delete job'));
      const dialog = await screen.findByRole('alertdialog');
      const confirm = within(dialog).getByRole('button', { name: 'Delete job' });
      const checkbox = within(dialog).getByRole('checkbox', { name: /Also delete recorded runs \(RN-2026-000007\)/ });
      expect(checkbox).toBeChecked();
      expect(confirm).toBeDisabled();
      await user.click(within(dialog).getByRole('radio', { name: /Reverse consumption/ }));
      await user.click(confirm);
      await waitFor(() =>
        expect(body).toEqual({ expectedVersion: 3, reverseConsumption: true, deleteRecordedRuns: true }),
      );
      expect(await screen.findByText('Job deleted')).toBeInTheDocument();
    });

    it('detaches recorded runs when the checkbox is cleared and then needs no choice for their material', async () => {
      let body: unknown;
      server.use(
        as(...deleter),
        http.get(`*/api/v1/machine-jobs/${jobId}`, () =>
          HttpResponse.json(jobFixture({ runs: [manualRun({ usages: [] }), recorded()] })),
        ),
        orderAssociation(null),
        noUnassignedRuns,
        http.delete(`*/api/v1/machine-jobs/${jobId}`, async ({ request }) => {
          body = await request.json();
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const user = userEvent.setup();
      renderRoute(<App />, `/workshop/jobs/${jobId}`);
      await screen.findByRole('table', { name: 'Runs' }, { timeout: 5000 });
      await user.click(overflowButton());
      await user.click(await screen.findByText('Delete job'));
      const dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('checkbox', { name: /Also delete recorded runs/ }));
      expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Delete job' }));
      await waitFor(() =>
        expect(body).toEqual({ expectedVersion: 3, reverseConsumption: false, deleteRecordedRuns: false }),
      );
    });

    it('blocks the delete and links the order when the job is on an order', async () => {
      server.use(
        as(...deleter),
        http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
        orderAssociation('0192f6f8-743e-7c77-a349-cd07c3e8a999'),
        noUnassignedRuns,
      );
      const user = userEvent.setup();
      renderRoute(<App />, `/workshop/jobs/${jobId}`);
      await screen.findByRole('table', { name: 'Runs' }, { timeout: 5000 });
      await user.click(overflowButton());
      await user.click(await screen.findByText('Delete job'));
      const dialog = await screen.findByRole('alertdialog');
      expect(await within(dialog).findByText('This job is on an order')).toBeInTheDocument();
      expect(within(dialog).getByRole('link', { name: /O-2026-0004/ })).toHaveAttribute(
        'href',
        '/orders/0192f6f8-743e-7c77-a349-cd07c3e8a999',
      );
      expect(within(dialog).getByRole('button', { name: 'Delete job' })).toBeDisabled();
    });

    it('shows the job-on-order notification when the server answers 409 job_on_order', async () => {
      server.use(
        as(...editor, PermissionId.machine_jobsdelete),
        http.get(`*/api/v1/machine-jobs/${jobId}`, () =>
          HttpResponse.json(jobFixture({ runs: [manualRun({ usages: [] })] })),
        ),
        noUnassignedRuns,
        http.delete(`*/api/v1/machine-jobs/${jobId}`, () =>
          HttpResponse.json({ code: 'job_on_order', message: 'on order' }, { status: 409 }),
        ),
      );
      const user = userEvent.setup();
      renderRoute(<App />, `/workshop/jobs/${jobId}`);
      await screen.findByRole('table', { name: 'Runs' }, { timeout: 5000 });
      await user.click(overflowButton());
      await user.click(await screen.findByText('Delete job'));
      const dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: 'Delete job' }));
      expect(await within(dialog).findByText('This job is on an order')).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Delete job' })).toBeDisabled();
    });
  });

  it('offers deleting a recorded run with machine_jobs.delete and warns about a running one', async () => {
    let body: unknown;
    const running = recordedRun({
      job: { id: jobId, displayId: 'J-2026-000001', title: 'Gearbox housing' },
      state: 'running',
      endedAt: null,
      usages: [],
      startedAt: iso(-30),
      estimatedEndAt: iso(30),
    });
    server.use(
      as(...editor, PermissionId.machine_jobsdelete),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture({ runs: [manualRun(), running] }))),
      noUnassignedRuns,
      http.delete(`*/api/v1/machine-runs/${recordedRunId}`, async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    await runAction(user, 'RN-2026-000007', 'Delete run');
    const dialog = await screen.findByRole('alertdialog');
    expect(
      within(dialog).getByText('Further printer reports for this run are ignored after it is deleted.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Delete run' }));
    await waitFor(() => expect(body).toEqual({ expectedVersion: running.version, reverseConsumption: false }));
  });

  it('offers only the outcome for a recorded run and start, runtime and outcome for a manual one', async () => {
    const updates: UpdateMachineRunRequest[] = [];
    const recorded = recordedRun({
      job: { id: jobId, displayId: 'J-2026-000001', title: 'Gearbox housing' },
      usagesFromMachine: true,
      hiddenFromSignage: false,
      version: 7,
    });
    const job = jobFixture({ runs: [manualRun(), recorded] });
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(job)),
      noUnassignedRuns,
      http.patch('*/api/v1/machine-runs/:runId', async ({ request }) => {
        updates.push((await request.json()) as UpdateMachineRunRequest);
        return HttpResponse.json({ run: recorded, job });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    await runAction(user, 'RN-2026-000001', 'Edit run');
    let dialog = await screen.findByRole('dialog', { name: 'Edit run' });
    expect(within(dialog).getByLabelText('Started at date')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Duration (h)')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await runAction(user, 'RN-2026-000007', 'Edit run');
    dialog = await screen.findByRole('dialog', { name: 'Edit run' });
    expect(within(dialog).queryByLabelText('Started at date')).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Duration (h)')).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Reported by the machine/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('combobox', { name: 'Outcome' }));
    await user.click(await screen.findByRole('option', { name: 'Partial failure' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updates).toEqual([{ outcome: 'partial_failure', expectedVersion: 7 }]));
  });

  it('maps a part of a line fed by several spools from the job page', async () => {
    const segment = (index: number, grams: string, customerFilament: boolean) => ({
      index,
      inputUnitExternalId: '0',
      slotExternalId: String(index),
      startedAt: iso(-90),
      startLayer: index === 0 ? null : 42,
      estimatedQuantityGrams: grams,
      split: 'gcode_layer' as const,
      spoolId: null,
      materialId: null,
      customerFilament,
    });
    const recorded = recordedRun({
      job: { id: jobId, displayId: 'J-2026-000001', title: 'Gearbox housing' },
      usages: [usage({ ownership: 'external', quantity: '5.620', materialName: 'PLA White' })],
      reportedUsageItems: [
        {
          lineNumber: 0,
          reportRevision: 1,
          slicerFilamentId: '1',
          plannedQuantityGrams: '11.38',
          estimatedQuantityGrams: '11.38',
          method: 'gcode_checkpoint',
          calculationVersion: 'bambu-gcode-v1',
          quality: 'medium',
          segments: [segment(0, '5.62', true), segment(1, '5.76', false)],
        },
      ],
    });
    server.use(
      as(...editor, PermissionId.inventoryread),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture({ runs: [recorded] }))),
      noUnassignedRuns,
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    const table = await screen.findByRole('table', { name: 'Material usage' }, { timeout: 5000 });
    expect(within(table).queryByText('Filament 1 part 1')).not.toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: 'Map Filament 1 part 2 of RN-2026-000007' }));
    const dialog = await screen.findByRole('dialog', { name: 'Map reported material' });
    // The dialog names the slot of that part and starts from its share, not the whole line.
    expect(within(dialog).getByText(/reported 5\.76 g for Unit 0 · Slot 1/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Quantity')).toHaveValue('5.76');
  });

  it('replaces the material usage of one run', async () => {
    let body: { usages: unknown[]; expectedVersion: number } | undefined;
    server.use(
      as(...editor, PermissionId.inventoryread),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
      noUnassignedRuns,
      http.get('*/api/v1/materials', () =>
        HttpResponse.json({
          items: [material],
          page: 1,
          pageSize: 100,
          total: 1,
          totalInventoryValue: material.inventoryValue,
        }),
      ),
      http.get('*/api/v1/filament-spools', () => HttpResponse.json({ items: [], page: 1, pageSize: 100, total: 0 })),
      http.put(`*/api/v1/machine-runs/${manualRunId}/usages`, async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json({ run: manualRun(), job: jobFixture() });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    await runAction(user, 'RN-2026-000001', 'Edit material usage');
    const dialog = await screen.findByRole('dialog', { name: 'Edit material usage' });
    const quantity = await within(dialog).findByLabelText('Quantity (g)');
    await user.clear(quantity);
    await user.type(quantity, '200');
    await user.click(within(dialog).getByRole('button', { name: 'Save usage' }));
    await waitFor(() =>
      expect(body).toMatchObject({
        expectedVersion: 2,
        usages: [{ ownership: 'makerspace', materialId, quantity: '200' }],
      }),
    );
  });

  it('edits the outcome override of the job', async () => {
    let updated: { outcomeOverride: string | null; machineId: string; expectedVersion: number } | undefined;
    server.use(
      as(...editor, PermissionId.machinesread),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
      noUnassignedRuns,
      http.get('*/api/v1/machines', () => HttpResponse.json({ items: [machine], page: 1, pageSize: 100, total: 1 })),
      http.patch(`*/api/v1/machine-jobs/${jobId}`, async ({ request }) => {
        updated = (await request.json()) as typeof updated;
        return HttpResponse.json(jobFixture({ outcome: 'failed', outcomeOverridden: true }));
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    await user.click(await screen.findByRole('button', { name: 'Edit job' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit job' });
    const override = within(dialog).getByRole('combobox', { name: 'Outcome override' });
    expect(override).toHaveValue('');
    expect(within(dialog).getByText('Derived from the runs: Successful.')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Duration (h)')).not.toBeInTheDocument();
    await user.click(override);
    await user.click(await screen.findByRole('option', { name: 'Failed' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save job' }));
    await waitFor(() => expect(updated).toMatchObject({ outcomeOverride: 'failed', machineId, expectedVersion: 3 }));
  });

  it('leaves price changes of a priced job to the order', async () => {
    server.use(
      as(PermissionId.machine_jobsread, PermissionId.machine_jobsoverride_price, PermissionId.ordersread),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
      orderAssociation(),
    );
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    expect(await screen.findByText('Not on an order')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit job' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Charge nothing' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set price' })).not.toBeInTheDocument();
  });

  it('gives a job without complete rates a price by hand', async () => {
    let adjusted: SetMachineJobPriceAdjustmentRequest | undefined;
    server.use(
      as(PermissionId.machine_jobsread, PermissionId.machine_jobsoverride_price),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () =>
        HttpResponse.json(jobFixture({ pricingStatus: 'incomplete', calculatedPrice: null, effectivePrice: null })),
      ),
      http.put(`*/api/v1/machine-jobs/${jobId}/price-adjustment`, async ({ request }) => {
        adjusted = (await request.json()) as SetMachineJobPriceAdjustmentRequest;
        return HttpResponse.json(jobFixture({ effectivePrice: '12.50' }));
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    await user.click(await screen.findByRole('button', { name: 'Set price' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Price (EUR)'), '12,5');
    await user.type(within(dialog).getByLabelText('Reason'), 'Agreed by phone');
    await user.click(within(dialog).getByRole('button', { name: 'Set price' }));
    await waitFor(() =>
      expect(adjusted).toEqual({ kind: 'fixed', value: '12.5', reason: 'Agreed by phone', expectedVersion: 3 }),
    );
  });

  it('shows a discount from before and lets it be removed', async () => {
    let cleared: VersionRequest | undefined;
    const adjusted = jobFixture({
      effectivePrice: '10.00',
      priceAdjustment: {
        kind: 'discount_percent',
        value: '20.0000',
        reason: 'Member discount',
        adjustedAt: '2026-09-16T10:00:00Z',
      },
    });
    server.use(
      as(PermissionId.machine_jobsread, PermissionId.machine_jobsoverride_price),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(adjusted)),
      http.delete(`*/api/v1/machine-jobs/${jobId}/price-adjustment`, async ({ request }) => {
        cleared = (await request.json()) as VersionRequest;
        return HttpResponse.json(jobFixture());
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    expect(await screen.findByText('Discount 20 %')).toBeInTheDocument();
    expect(screen.getByText('−€2.50')).toBeInTheDocument();
    expect(screen.getByText('Member discount')).toBeInTheDocument();
    await user.click(overflowButton());
    await user.click(await screen.findByText('Use calculated price'));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: /^(Remove adjustment|Use calculated price)$/ }));
    await waitFor(() => expect(cleared).toEqual({ expectedVersion: 3 }));
  });

  it('offers no price adjustment without the override permission', async () => {
    server.use(
      as(...editor),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
      noUnassignedRuns,
    );
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    expect(await screen.findByRole('heading', { name: 'Gearbox housing' }, { timeout: 5000 })).toBeInTheDocument();
    expect(overflowButton()).toBeFalsy();
  });

  it('says so when the job does not exist', async () => {
    server.use(
      as(PermissionId.machine_jobsread),
      http.get(`*/api/v1/machine-jobs/${jobId}`, () =>
        HttpResponse.json({ code: 'not_found', message: 'Not found' }, { status: 404 }),
      ),
    );
    renderRoute(<App />, `/workshop/jobs/${jobId}`);
    expect(await screen.findByText('This job does not exist')).toBeInTheDocument();
  });

  describe('recalculating and refreshing the charge', () => {
    const incomplete = () => jobFixture({ pricingStatus: 'incomplete', calculatedPrice: null, effectivePrice: null });
    const orderId = '0192f6f8-743e-7c77-a349-cd07c3e8a999';
    const itemId = '0192f6f8-743e-7c77-a349-cd07c3e8a998';
    const charged = (sourceChanged: boolean) =>
      http.get(`*/api/v1/machine-jobs/${jobId}/order-association`, () =>
        HttpResponse.json({ orderId, orderReference: 'O-2026-0004', orderItemId: itemId, sourceChanged }),
      );
    const order = http.get(`*/api/v1/orders/${orderId}`, () => HttpResponse.json({ id: orderId, version: 7 }));

    it('recalculates an incomplete job from the notification and shows the new price', async () => {
      let repriced: VersionRequest | undefined;
      let current = incomplete();
      server.use(
        as(...editor),
        http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(current)),
        noUnassignedRuns,
        http.post(`*/api/v1/machine-jobs/${jobId}/reprice`, async ({ request }) => {
          repriced = (await request.json()) as VersionRequest;
          current = jobFixture({ calculatedPrice: '42.00', effectivePrice: '42.00' });
          return HttpResponse.json(current);
        }),
      );
      const user = userEvent.setup();
      renderRoute(<App />, `/workshop/jobs/${jobId}`);
      expect((await screen.findAllByText('Price incomplete', {}, { timeout: 5000 })).length).toBeGreaterThan(0);
      await user.click(screen.getAllByRole('button', { name: 'Recalculate price' })[0]);
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Partner')).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Recalculate price' }));
      await waitFor(() => expect(repriced).toEqual({ expectedVersion: 3 }));
      expect(await screen.findByText('Price recalculated')).toBeInTheDocument();
      expect((await screen.findAllByText('€42.00')).length).toBeGreaterThan(0);
    });

    it('hides the recalculation without the edit permission', async () => {
      server.use(
        as(PermissionId.machine_jobsread),
        http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(incomplete())),
      );
      renderRoute(<App />, `/workshop/jobs/${jobId}`);
      expect((await screen.findAllByText('Price incomplete', {}, { timeout: 5000 })).length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: 'Recalculate price' })).not.toBeInTheDocument();
    });

    it('refreshes the order charge of a changed job', async () => {
      let command: unknown;
      server.use(
        as(...editor, PermissionId.ordersread, PermissionId.orderswrite),
        http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
        noUnassignedRuns,
        charged(true),
        order,
        http.post(`*/api/v1/orders/${orderId}/items/${itemId}/refresh`, async ({ request }) => {
          command = await request.json();
          return HttpResponse.json({ id: orderId, version: 8 });
        }),
      );
      const user = userEvent.setup();
      renderRoute(<App />, `/workshop/jobs/${jobId}`);
      const button = await screen.findByRole('button', { name: 'Refresh order charge' }, { timeout: 5000 });
      await waitFor(() => expect(button).toBeEnabled());
      await user.click(button);
      await waitFor(() => expect(command).toMatchObject({ expectedVersion: 7, operationKey: expect.any(String) }));
      expect(await screen.findByText('Order charge refreshed')).toBeInTheDocument();
    });

    it('shows the backend message and keeps the charge when the order cannot be edited', async () => {
      server.use(
        as(...editor, PermissionId.ordersread, PermissionId.orderswrite),
        http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
        noUnassignedRuns,
        charged(true),
        order,
        http.post(`*/api/v1/orders/${orderId}/items/${itemId}/refresh`, () =>
          HttpResponse.json(
            { code: 'order_not_editable', message: 'The order is no longer a draft.' },
            { status: 422 },
          ),
        ),
      );
      const user = userEvent.setup();
      renderRoute(<App />, `/workshop/jobs/${jobId}`);
      const button = await screen.findByRole('button', { name: 'Refresh order charge' }, { timeout: 5000 });
      await waitFor(() => expect(button).toBeEnabled());
      await user.click(button);
      expect(await screen.findByText(/The order is no longer a draft\./)).toBeInTheDocument();
      expect(screen.getAllByText(/the charge keeps its price/).length).toBeGreaterThan(0);
    });

    it('offers no charge refresh when the job is unchanged or the permission is missing', async () => {
      server.use(
        as(...editor, PermissionId.ordersread),
        http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
        noUnassignedRuns,
        charged(true),
      );
      const { unmount } = renderRoute(<App />, `/workshop/jobs/${jobId}`);
      expect(await screen.findByText('Changed after charge', {}, { timeout: 5000 })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Refresh order charge' })).not.toBeInTheDocument();
      unmount();
      server.use(as(...editor, PermissionId.ordersread, PermissionId.orderswrite), charged(false));
      renderRoute(<App />, `/workshop/jobs/${jobId}`);
      expect((await screen.findAllByText('O-2026-0004', {}, { timeout: 5000 })).length).toBeGreaterThan(0);
      expect(screen.queryByText('Changed after charge')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Refresh order charge' })).not.toBeInTheDocument();
    });
  });

  describe('adding a finished job to an order', () => {
    const writer = [...editor, PermissionId.ordersread, PermissionId.orderswrite] as const;
    const draft = {
      id: '0192f6f8-743e-7c77-a349-cd07c3e8a777',
      reference: 'O-2026-000099',
      status: 'draft',
      customer: { kind: 'organization', id: jobCustomer.id, displayName: jobCustomer.displayName },
      items: [],
      totalAmount: '0.00',
      version: 1,
    };
    const orders = (items: object[], requests: URL[] = []) =>
      http.get('*/api/v1/orders', ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json({ items, page: 1, pageSize: 100, total: items.length });
      });

    it('hides Add to order for a job with nothing to bill and says so in the billing tile', async () => {
      server.use(
        as(...writer),
        http.get(`*/api/v1/machine-jobs/${jobId}`, () =>
          HttpResponse.json(jobFixture({ nothingToBill: true, effectivePrice: '0.00', calculatedPrice: '0.00' })),
        ),
        orderAssociation(),
        noUnassignedRuns,
      );
      renderRoute(<App />, `/workshop/jobs/${jobId}`);
      expect(await screen.findByText('Nothing to bill', {}, { timeout: 5000 })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add to order' })).not.toBeInTheDocument();
    });

    it('asks for the drafts of the recipient by customerId and offers the existing draft', async () => {
      const requests: URL[] = [];
      server.use(
        as(...writer),
        http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
        orderAssociation(),
        noUnassignedRuns,
        orders([draft], requests),
      );
      const user = userEvent.setup();
      renderRoute(<App />, `/workshop/jobs/${jobId}`);
      await user.click(await screen.findByRole('button', { name: 'Add to order' }, { timeout: 5000 }));
      const dialog = await screen.findByRole('dialog');
      expect(await within(dialog).findByText(/1 draft order of/)).toBeInTheDocument();
      const request = requests.at(-1)!;
      expect(request.searchParams.get('customerId')).toBe(jobCustomer.id);
      expect(request.searchParams.get('status')).toBe('draft');
      expect(request.searchParams.has('search')).toBe(false);
      expect(within(dialog).getByRole('radio', { name: /Draft order of/ })).toBeEnabled();
    });

    it('explains that a new draft order is created when the recipient has none', async () => {
      server.use(
        as(...writer),
        http.get(`*/api/v1/machine-jobs/${jobId}`, () => HttpResponse.json(jobFixture())),
        orderAssociation(),
        noUnassignedRuns,
        orders([]),
      );
      const user = userEvent.setup();
      renderRoute(<App />, `/workshop/jobs/${jobId}`);
      await user.click(await screen.findByRole('button', { name: 'Add to order' }, { timeout: 5000 }));
      const dialog = await screen.findByRole('dialog');
      expect(
        await within(dialog).findByText(/has no draft order\. A new draft order will be created\./),
      ).toBeInTheDocument();
      expect(within(dialog).getByRole('radio', { name: /Draft order of/ })).toBeDisabled();
    });
  });
});
