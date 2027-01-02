import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionId, type StatisticsReportTemplateInput } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { statisticsActivity, statisticsIds as ids } from '../../test/statisticsActivity';

const reader = [PermissionId.statisticsread, PermissionId.attendancestatisticsread, PermissionId.machine_jobsread];
const template = '0192f6f8-743e-7c77-a349-cd07c3e8d901';
const october = 'from=2026-10-01&to=2026-10-31';
let asked: URLSearchParams[];
const as = (...permissions: PermissionId[]) =>
  server.use(http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))));
const figure = (name: RegExp) => screen.findByRole('button', { name }, { timeout: 8000 });

beforeEach(() => {
  asked = [];
  as(...reader);
  server.use(
    http.get('*/api/v1/statistics/activity', ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json(statisticsActivity());
    }),
    http.get('*/api/v1/statistics/trainings', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/statistics/report-templates', () => HttpResponse.json({ items: [] })),
  );
});

describe('the statistics page', () => {
  it('asks for the period with the one it is compared with and shows the visits', async () => {
    renderRoute(<App />, `/statistics?${october}`);
    expect(await figure(/^Visits/)).toHaveTextContent('45');
    expect(asked[0].get('to')).toBe('2026-10-31');
    expect(asked[0].get('from')! < '2026-10-01').toBe(true);
  });

  it('leads from a machine to its jobs with the filters set', async () => {
    renderRoute(<App />, `/statistics?tab=jobs&${october}&machine=${ids.printer}`);
    const links = await screen.findAllByRole('link', { name: /Show .*job/i }, { timeout: 8000 });
    const target = new URL(links[0].getAttribute('href')!, 'http://localhost');
    expect(target.pathname).toBe('/workshop/jobs');
    expect(Object.fromEntries(target.searchParams)).toMatchObject({
      period: 'custom',
      from: '2026-10-01',
      to: '2026-10-31',
      machine: ids.printer,
    });
  });

  it('shows no figures of visitors without the permission for them', async () => {
    as(PermissionId.statisticsread);
    server.use(
      http.get('*/api/v1/statistics/activity', () => {
        const activity = statisticsActivity();
        return HttpResponse.json({
          ...activity,
          openDays: activity.openDays.map((day) => ({ ...day, visits: null, people: null })),
        });
      }),
    );
    renderRoute(<App />, `/statistics?${october}`);
    expect(await screen.findByRole('tab', { name: 'Machines', selected: true }, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Visitors' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Visits/ })).not.toBeInTheDocument();
  });

  it('says so when the numbers could not be loaded', async () => {
    server.use(
      http.get('*/api/v1/statistics/activity', () =>
        HttpResponse.json({ code: 'internal', message: 'Broken' }, { status: 500 }),
      ),
    );
    renderRoute(<App />, '/statistics');
    expect(await screen.findByRole('button', { name: /try again|retry/i }, { timeout: 8000 })).toBeInTheDocument();
  });
});

describe('the report', () => {
  const menu = async (user: ReturnType<typeof userEvent.setup>) =>
    user.click(await screen.findByRole('button', { name: 'Template' }, { timeout: 8000 }));

  it('saves a report as a template under its own name', async () => {
    as(...reader, PermissionId.statisticsreportsmanage);
    const sent: StatisticsReportTemplateInput[] = [];
    server.use(
      http.post('*/api/v1/statistics/report-templates', async ({ request }) => {
        const body = (await request.json()) as StatisticsReportTemplateInput;
        sent.push(body);
        return HttpResponse.json(
          { id: template, ...body, version: 1, updatedAt: '2026-10-31T10:00:00Z' },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, `/statistics?tab=report&${october}`);
    await menu(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Save as new…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save as a new template' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Semester for HTU');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].name).toBe('Semester for HTU');
    expect(sent[0].document.blocks.length).toBeGreaterThan(5);
  });

  it('offers no saving without statistics.reports.manage, but the download', async () => {
    const user = userEvent.setup();
    renderRoute(<App />, `/statistics?tab=report&${october}`);
    expect(await screen.findByRole('button', { name: 'Download' }, { timeout: 8000 })).toBeEnabled();
    // The one in the closed dialog is always in the document.
    expect(screen.getAllByRole('button', { name: 'Save' }).filter((item) => !item.closest('.cds--modal'))).toEqual([]);
    await menu(user);
    expect(screen.queryByRole('menuitem', { name: 'Save as new…' })).not.toBeInTheDocument();
  });
});
