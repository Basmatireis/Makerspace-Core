import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  PermissionId,
  type Announcement,
  type AnnouncementList,
  type SignageAnnouncement,
} from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const HOUR = 3_600_000;
const at = (hours: number) => new Date(Math.floor(Date.now() / 60_000) * 60_000 + hours * HOUR).toISOString();
const id = (tail: string) => `0192f6f8-743e-7c77-a349-cd07c3e8b${tail}`;

const announcement = (patch: Partial<Announcement> = {}): Announcement => ({
  id: id('201'),
  title: { de: 'Heute früher zu', en: null },
  text: { de: 'Morgen wieder wie immer.', en: null },
  linkUrl: null,
  linkLabel: null,
  tone: 'warning',
  color: null,
  imageId: null,
  startsAt: at(-2),
  endsAt: at(5),
  website: true,
  screens: { style: 'full', displayIds: null },
  kiosk: null,
  app: null,
  reach: null,
  canEdit: true,
  version: 3,
  ...patch,
});

const listOf = (patch: Partial<AnnouncementList> = {}): AnnouncementList => ({
  items: [announcement()],
  sources: [
    { source: 'breaks', website: true, screens: false, kiosk: false },
    { source: 'events', website: false, screens: false, kiosk: false },
  ],
  automatic: [
    {
      id: id('301'),
      source: 'breaks',
      title: { de: 'Wir machen Pause bis 6. Jänner', en: 'We are closed until 6 January' },
      text: { de: 'Der nächste Open Day ist am Montag, 11. Jänner.', en: null },
      startsAt: at(-48),
      endsAt: at(48),
    },
  ],
  displays: [{ id: id('401'), name: 'Entrance' }],
  roles: [{ id: id('501'), name: 'Crew' }],
  places: ['website', 'screens', 'kiosk', 'app'],
  ...patch,
});

function open(patch: Partial<AnnouncementList> = {}, permissions: PermissionId[] = [PermissionId.websitemanage]) {
  const requests: { method: string; path: string; body: unknown }[] = [];
  let list = listOf(patch);
  const record = async (request: Request) => {
    const path = new URL(request.url).pathname.replace(/^.*\/api\/v1/, '');
    const body: unknown = await request
      .clone()
      .json()
      .catch(() => null);
    requests.push({ method: request.method, path, body });
    return body as Record<string, unknown>;
  };
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/announcements', () => HttpResponse.json(list)),
    http.post('*/api/v1/announcements', async ({ request }) => {
      const body = await record(request);
      const item = announcement({ ...body, id: id('209'), startsAt: (body.startsAt as string) ?? at(0), version: 1 });
      list = { ...list, items: [item, ...list.items] };
      return HttpResponse.json(item, { status: 201 });
    }),
    http.put('*/api/v1/announcements/automatic/:source', async ({ request, params }) => {
      const setting = { source: params.source, ...(await record(request)) } as AnnouncementList['sources'][number];
      list = { ...list, sources: list.sources.map((item) => (item.source === setting.source ? setting : item)) };
      return HttpResponse.json(setting);
    }),
    http.put('*/api/v1/announcements/:id', async ({ request }) => {
      const { expectedVersion, ...body } = await record(request);
      const item = announcement({ ...body, version: (expectedVersion as number) + 1 });
      list = { ...list, items: [item] };
      return HttpResponse.json(item);
    }),
    http.post('*/api/v1/announcements/:id/stop', async ({ request }) => {
      await record(request);
      const item = announcement({ endsAt: at(-0.01), version: 4 });
      list = { ...list, items: [item] };
      return HttpResponse.json(item);
    }),
  );
  return { requests, user: userEvent.setup(), ...renderRoute(<App />, '/announcements') };
}

const row = (name: string) => screen.findByRole('button', { name });

describe('Announcements', () => {
  it('lists written and automatic announcements and opens the form below the row', async () => {
    const { user } = open();
    const written = await row('Heute früher zu');
    expect(screen.getByText('Automatic')).toBeInTheDocument();
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
    await user.click(written);
    expect(written).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Title')).toHaveValue('Heute früher zu');
    expect(screen.getByRole('button', { name: 'Stop now' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('shows the English texts, the German ones without an English version, and finds both', async () => {
    const { user } = open({
      items: [announcement(), announcement({ id: id('202'), title: { de: 'Neue Drucker', en: 'New printers' } })],
    });
    await user.click(await row('We are closed until 6 January'));
    expect(screen.getByRole('heading', { name: 'We are closed until 6 January' })).toBeInTheDocument();
    expect(screen.getAllByText('Der nächste Open Day ist am Montag, 11. Jänner.')).not.toHaveLength(0);
    expect(screen.queryByText(/Wir machen Pause/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Heute früher zu' })).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox', { name: 'Search announcements' }), 'Neue Drucker');
    expect(screen.getByRole('button', { name: 'New printers' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Heute früher zu' })).not.toBeInTheDocument();
  });

  it('saves changes with the version, keeps untouched times exact and asks before dropping edits', async () => {
    const { user, requests } = open();
    await user.click(await row('Heute früher zu'));
    await user.type(screen.getByLabelText('Title'), '! ');
    await user.click(screen.getByRole('button', { name: 'We are closed until 6 January' }));
    const dialog = await screen.findByRole('alertdialog', { name: /Discard unsaved changes/ });
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    await user.click(screen.getByRole('checkbox', { name: 'Show on Kiosk' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toMatchObject({
      method: 'PUT',
      body: {
        expectedVersion: 3,
        title: { de: 'Heute früher zu!', en: null },
        website: true,
        screens: { style: 'full', displayIds: null },
        kiosk: { style: 'start', mustTap: false },
        app: null,
      },
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument());
    expect(screen.getByLabelText('Title')).toHaveValue('Heute früher zu!');
  });

  it('writes a new one for the places the user may use and needs a German title and a role for the app', async () => {
    const { user, requests } = open({ items: [], places: ['screens', 'kiosk', 'app'] });
    await user.click(await screen.findByRole('button', { name: 'New announcement' }));
    expect(screen.queryByRole('checkbox', { name: 'Show on Website' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Show on Screens' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Show on App' })).not.toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Show on App' }));
    await user.click(screen.getByRole('button', { name: 'Show now' }));
    expect(await screen.findByText('Enter a German title')).toBeInTheDocument();
    expect(screen.getByText('Choose at least one role')).toBeInTheDocument();
    expect(requests).toHaveLength(0);
    // The missing choice came to the front, and the other places still open.
    const where = screen.getByRole('group', { name: 'Where' });
    expect(screen.getByRole('group', { name: 'Preview: App' })).toBeInTheDocument();
    await user.click(within(where).getByRole('button', { name: 'Kiosk' }));
    expect(screen.getByRole('group', { name: 'Preview: Kiosk' })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Show on App' }));
    await user.type(screen.getByLabelText('Title'), 'Neue Drucker');
    await user.click(screen.getByRole('button', { name: 'Critical' }));
    await user.click(screen.getByRole('button', { name: 'Show now' }));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0].body).toMatchObject({
      title: { de: 'Neue Drucker', en: null },
      text: null,
      tone: 'critical',
      startsAt: null,
      endsAt: null,
      website: false,
      app: null,
    });
    expect(await row('Neue Drucker')).toHaveAttribute('aria-expanded', 'true');
  });

  it('does not turn deleted screens into every screen', async () => {
    const { user, requests } = open({ items: [announcement({ screens: { style: 'banner', displayIds: [] } })] });
    await user.click(await row('Heute früher zu'));
    await user.type(screen.getByLabelText('Title'), '!');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The chosen screens were deleted. Choose others.')).toBeInTheDocument();
    expect(requests).toHaveLength(0);
  });

  it('stops a running one', async () => {
    const { user, requests } = open();
    await user.click(await row('Heute früher zu'));
    await user.click(screen.getByRole('button', { name: 'Stop now' }));
    await waitFor(() => expect(requests[0]).toMatchObject({ method: 'POST', body: { expectedVersion: 3 } }));
    expect(await screen.findByText('Ended')).toBeInTheDocument();
  });

  it('switches a place of the breaks and only lets the user touch their own places', async () => {
    const { user, requests } = open({ places: ['screens', 'kiosk'] });
    const breaks = await screen.findByRole('group', { name: 'Show breaks on' });
    expect(within(breaks).getByRole('checkbox', { name: 'Website' })).toBeDisabled();
    await user.click(within(breaks).getByRole('checkbox', { name: 'Screens' }));
    await waitFor(() =>
      expect(requests).toEqual([
        {
          method: 'PUT',
          path: '/announcements/automatic/breaks',
          body: { website: true, screens: true, kiosk: false },
        },
      ]),
    );
    expect(await screen.findAllByText('Website · Screens')).not.toHaveLength(0);
  });

  it('shows somebody else’s announcement without a form', async () => {
    const { user } = open({ items: [announcement({ canEdit: false })], places: [] });
    await user.click(await row('Heute früher zu'));
    expect(screen.getByText(/You can only read this/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New announcement' })).not.toBeInTheDocument();
  });

  it('offers to stop what was started from a template on Signage', async () => {
    const old = {
      id: id('601'),
      startsAt: at(-3),
      endsAt: null,
      version: 7,
      status: 'active',
      rendered: { title: 'Laser defekt', body: '' },
    } as unknown as SignageAnnouncement;
    let stopped: unknown;
    server.use(
      http.get('*/api/v1/signage/announcements', () => HttpResponse.json({ items: stopped ? [] : [old] })),
      http.delete('*/api/v1/signage/announcements/:id', async ({ request }) => {
        stopped = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = open({ items: [] }, [PermissionId.signageread, PermissionId.signageoverride]);
    await user.click(await row('Laser defekt'));
    await user.click(screen.getByRole('button', { name: 'Stop now' }));
    const dialog = await screen.findByRole('alertdialog', { name: /Stop announcement/ });
    await user.click(within(dialog).getByRole('button', { name: /Stop$/ }));
    await waitFor(() => expect(stopped).toEqual({ expectedVersion: 7 }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Laser defekt' })).not.toBeInTheDocument());
  });
});
