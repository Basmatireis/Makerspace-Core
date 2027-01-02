import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PermissionId, OpenDayPeriodStatus } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { openDay, period, requirement, slot } from './testData';

const day = (id: string, date: string, joinable = true) =>
  openDay(id, [
    slot(`${id}-slot`, date, '17:00', '21:00', [
      requirement(`${id}-sup`, 'supervisor', 2, { assignedCount: 1, eligible: true, canJoin: joinable }),
      requirement(`${id}-tr`, 'trainee', 1),
    ]),
  ]);

function mock(
  permissions: PermissionId[],
  periods = [
    period({ id: 'p-staffing' }),
    period({ id: 'p-draft', name: 'Summer draft', status: 'draft' as OpenDayPeriodStatus }),
  ],
) {
  const schedule = (id: string) => ({
    period: periods.find((item) => item.id === id) ?? periods[0],
    items: [day(`${id}-d1`, '2099-11-10'), day(`${id}-d2`, '2099-11-12', false)],
    timeZone: 'Europe/Vienna',
  });
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/open-day-periods', () => HttpResponse.json({ items: periods })),
    http.get('*/api/v1/open-day-periods/:id/open-days', ({ params }) => HttpResponse.json(schedule(String(params.id)))),
    http.get('*/api/v1/open-day-periods/:id/calendar-context', () =>
      HttpResponse.json({
        timeZone: 'Europe/Vienna',
        countryCode: 'AT',
        subdivisionCode: null,
        languageCode: 'en',
        entries: [],
        academicBreaks: [],
      }),
    ),
    http.get('*/api/v1/open-day-periods/:id/series', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/open-day-eligibility-roles', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/me/dashboard', () =>
      HttpResponse.json({ person: { firstName: 'Ada', memberSince: '2026-01-01' } }),
    ),
    http.get('*/api/v1/supervisor-dashboard', () =>
      HttpResponse.json({ code: 'forbidden', message: 'no' }, { status: 403 }),
    ),
    http.get('*/api/v1/academic-breaks', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/open-day-academic-breaks', () => HttpResponse.json({ items: [] })),
  );
}

describe('Open Days list and calendar view', () => {
  it('starts in the view stored on the account', async () => {
    mock(['open_days.read', 'open_days.signup']);
    server.use(
      http.get('*/api/v1/me/preferences', () =>
        HttpResponse.json({ items: [{ key: 'openDays.view', value: 'calendar', updatedAt: '2026-01-01T00:00:00Z' }] }),
      ),
    );
    renderRoute(<App />, '/open-days/p-staffing');
    expect(await screen.findByRole('group', { name: 'Period calendar' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: /17:00–21:00/ })).not.toBeInTheDocument();
  });

  it('shows the list when nothing is stored and saves the choice on the account', async () => {
    mock(['open_days.read', 'open_days.signup']);
    const saved: unknown[] = [];
    server.use(
      http.put('*/api/v1/me/preferences/openDays.view', async ({ request }) => {
        const body = (await request.json()) as { value: string };
        saved.push(body);
        return HttpResponse.json({ key: 'openDays.view', value: body.value, updatedAt: '2026-01-01T00:00:00Z' });
      }),
    );
    renderRoute(<App />, '/open-days/p-staffing');
    await screen.findAllByRole('listitem', { name: /17:00–21:00/ });
    // The toolbar's icon-only toggle is found by its guide anchor.
    await userEvent.click(document.querySelector('[data-guide="open-days-view"]') as Element);
    expect(await screen.findByRole('group', { name: 'Period calendar' }, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => expect(saved).toEqual([{ value: 'calendar' }]));
  });
});

describe('Open Days routing', () => {
  it('sends people without open_days.manage to the schedule of the current visible period, never a draft', async () => {
    mock(['open_days.read', 'open_days.signup']);
    const { router } = renderRoute(<App />, '/open-days');
    await waitFor(() => expect(router.state.location.pathname).toBe('/open-days/p-staffing'));
    expect(await screen.findByRole('tab', { name: /Open for me/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Open Days' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Short-staffed/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Summer draft')).not.toBeInTheDocument();
  });

  it('gives the Leitung the period list with Periods and Breaks tabs, drafts included', async () => {
    mock(['open_days.read', 'open_days.manage']);
    const { router } = renderRoute(<App />, '/open-days');
    expect(await screen.findByRole('tab', { name: 'Periods' })).toBeInTheDocument();
    expect(await screen.findByText('Summer draft')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/open-days');
    await userEvent.click(screen.getByRole('tab', { name: 'Breaks' }));
    await waitFor(() => expect(router.state.location.search).toBe('?tab=breaks'));
  });

  it('lists past breaks under their own heading, the latest first', async () => {
    mock(['open_days.read', 'open_days.manage']);
    const item = (name: string, startsOn: string, endsOn: string) => ({
      id: name,
      name,
      startsOn,
      endsOn,
      version: 1,
      createdAt: '2001-01-01T00:00:00Z',
      updatedAt: '2001-01-01T00:00:00Z',
    });
    server.use(
      http.get('*/api/v1/open-day-academic-breaks', () =>
        HttpResponse.json({
          items: [
            item('Older', '2001-02-01', '2001-02-28'),
            item('Later', '2001-07-01', '2001-09-30'),
            item('Running', '2001-12-24', '2099-01-06'),
            item('Coming', '2099-02-01', '2099-02-28'),
          ],
        }),
      ),
    );
    renderRoute(<App />, '/open-days?tab=breaks');
    const table = await screen.findByRole('table', { name: 'Breaks' });
    const names = () =>
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getAllByRole('cell')[0].textContent);
    expect(names()).toEqual(['Running', 'Coming', expect.stringContaining('Past breaks'), 'Later', 'Older']);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search breaks' }), 'coming');
    await waitFor(() => expect(names()).toEqual(['Coming']));
  });

  it('opens the old day URL as the period schedule with that day selected', async () => {
    mock(['open_days.read', 'open_days.signup']);
    const { router } = renderRoute(<App />, '/open-days/p-staffing/days/p-staffing-d1');
    await waitFor(() => expect(router.state.location.pathname).toBe('/open-days/p-staffing'));
    expect(router.state.location.search).toBe('?day=p-staffing-d1');
    const panel = await screen.findByRole('dialog', { name: 'Open day details' });
    expect(await within(panel).findByRole('heading', { name: /Supervisors/ })).toBeInTheDocument();
  });

  it('shows Join only where the API says the viewer can join', async () => {
    mock(['open_days.read', 'open_days.signup']);
    renderRoute(<App />, '/open-days/p-staffing');
    const rows = await screen.findAllByRole('listitem', { name: /17:00–21:00/ });
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByRole('button', { name: 'Join' })).toBeInTheDocument();
    expect(within(rows[1]).queryByRole('button', { name: 'Join' })).not.toBeInTheDocument();
  });
});

describe('Open days that are over', () => {
  const pastDay = openDay('past-d1', [
    slot('past-d1-slot', '2001-11-10', '17:00', '21:00', [
      { ...requirement('past-d1-sup', 'supervisor', 2), assignments: [] },
      { ...requirement('past-d1-tr', 'trainee', 0), assignments: [] },
    ]),
  ]);
  const showPastDay = (permissions: PermissionId[]) => {
    mock(permissions);
    server.use(
      http.get('*/api/v1/open-day-periods/:id/open-days', () =>
        HttpResponse.json({ period: period({ id: 'p-staffing' }), items: [pastDay], timeZone: 'Europe/Vienna' }),
      ),
    );
    renderRoute(<App />, '/open-days/p-staffing?day=past-d1');
    return screen.findByRole('dialog', { name: 'Open day details' });
  };

  it('stay read-only for the Leitung without open_days.edit_past', async () => {
    const panel = await showPastDay([
      'open_days.read',
      'open_days.read_assignments',
      'open_days.manage',
      'open_days.assign',
    ]);
    expect(await within(panel).findByRole('heading', { name: /Supervisors/ })).toBeInTheDocument();
    expect(within(panel).queryByLabelText('Edit this open day')).not.toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Assign' })).not.toBeInTheDocument();
    expect(within(panel).queryByText('This open day is over.')).not.toBeInTheDocument();
  });

  it('can be corrected with open_days.edit_past, without messages to anyone', async () => {
    const panel = await showPastDay([
      'open_days.read',
      'open_days.read_assignments',
      'open_days.manage',
      'open_days.assign',
      'open_days.edit_past',
    ]);
    expect(await within(panel).findByLabelText('Edit this open day')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Assign' })).toBeInTheDocument();
    expect(within(panel).getByText('This open day is over.')).toBeInTheDocument();
  });
});
