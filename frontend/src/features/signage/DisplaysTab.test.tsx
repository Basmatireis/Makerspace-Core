import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { displayFixture, groupFixture, ids, mockSignage, sceneFixture } from './testFixtures';

const offline = displayFixture({
  id: '0192f6f8-743e-7c77-a349-cd07c3e8a152',
  name: 'Laser room',
  location: '',
  aspectRatio: { width: 16, height: 9 },
  status: 'offline',
  lastHeartbeatAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  publishedRevision: 1,
  pendingChanges: [
    { kind: 'scene', name: 'Open days poster', change: 'modified' },
    { kind: 'rule', name: '', change: 'added' },
  ],
  currentRule: null,
  currentSceneId: null,
});

describe('Displays tab', () => {
  it('lists displays with status, now showing and publication state', async () => {
    mockSignage([PermissionId.signageread], { displays: [displayFixture(), offline] });
    renderRoute(<App />, '/signage');
    const card = async (name: string) => within((await screen.findByRole('link', { name })).closest('li')!);
    const entrance = await card('Entrance window');
    expect(screen.getByRole('link', { name: 'Entrance window' })).toHaveAttribute(
      'href',
      `/signage/displays/${ids.display}`,
    );
    expect(entrance.getByText('Online')).toBeInTheDocument();
    expect(await entrance.findByText('Open days poster')).toBeInTheDocument();
    expect(entrance.getByText('Default scenes')).toBeInTheDocument();
    expect(await entrance.findByText('Welcome')).toBeInTheDocument();
    expect(entrance.queryByText(/unpublished/)).not.toBeInTheDocument();
    const laser = await card('Laser room');
    expect(laser.getByText(/^Offline/)).toBeInTheDocument();
    expect(laser.getByText('last seen 2 h ago')).toBeInTheDocument();
    expect(laser.getByText('2 unpublished changes')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pair display' })).not.toBeInTheDocument();
  });

  it('shows the player address in the empty state and above the code field of the pair dialog', async () => {
    mockSignage([PermissionId.signageread, PermissionId.signagemanage], { displays: [] });
    renderRoute(<App />, '/signage');
    const address = `${window.location.origin}/player/`;
    expect(await screen.findByText('No displays yet')).toBeInTheDocument();
    expect(screen.getByText(address)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: 'Pair display' })[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(address)).toBeInTheDocument();
    expect(within(dialog).getByText(/in the kiosk browser; it shows a 6-character code\./)).toBeInTheDocument();
  });

  it('pairs a display by code and opens it', async () => {
    mockSignage([PermissionId.signageread, PermissionId.signagemanage], { displays: [displayFixture()] });
    let body: unknown;
    server.use(
      http.post('*/api/v1/signage/displays', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(displayFixture({ name: 'Workshop' }), { status: 201 });
      }),
    );
    renderRoute(<App />, '/signage');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pair display' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Pairing code'), 'k7f 2qx');
    await user.type(within(dialog).getByLabelText('Name'), 'Workshop');
    await user.selectOptions(within(dialog).getByLabelText('Aspect ratio'), '9:16 (portrait)');
    await user.selectOptions(within(dialog).getByLabelText('Scene 1'), 'Open days poster');
    await user.click(within(dialog).getByRole('button', { name: 'Pair display' }));
    await waitFor(() =>
      expect(body).toEqual({
        code: 'K7F2QX',
        name: 'Workshop',
        location: '',
        aspectRatio: { width: 9, height: 16 },
        visibleFromOutside: false,
        defaultScenes: [{ sceneId: ids.scene, seconds: 20, transition: 'fade' }],
      }),
    );
    expect(await screen.findByRole('heading', { name: 'Entrance window' })).toBeInTheDocument();
  });

  it('pairs with a custom aspect ratio and reduces a pixel size', async () => {
    mockSignage([PermissionId.signageread, PermissionId.signagemanage], {
      displays: [displayFixture()],
      scenes: [sceneFixture({ aspectRatio: { width: 8, height: 5 } })],
    });
    let body: { aspectRatio?: unknown } = {};
    server.use(
      http.post('*/api/v1/signage/displays', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json(displayFixture({ name: 'Workshop' }), { status: 201 });
      }),
    );
    renderRoute(<App />, '/signage');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pair display' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Pairing code'), 'k7f2qx');
    await user.type(within(dialog).getByLabelText('Name'), 'Workshop');
    await user.selectOptions(within(dialog).getByLabelText('Aspect ratio'), 'Custom…');
    const custom = within(dialog).getByLabelText('Custom ratio (width:height)');
    await user.clear(custom);
    await user.type(custom, 'abc');
    await user.click(within(dialog).getByRole('button', { name: 'Pair display' }));
    expect(await within(dialog).findByText(/Enter the ratio as width:height/)).toBeInTheDocument();
    expect(body.aspectRatio).toBeUndefined();
    await user.clear(custom);
    await user.type(custom, '1920x1200');
    await user.selectOptions(within(dialog).getByLabelText('Scene 1'), 'Open days poster');
    await user.click(within(dialog).getByRole('button', { name: 'Pair display' }));
    await waitFor(() => expect(body.aspectRatio).toEqual({ width: 8, height: 5 }));
  });

  it('submits the pair modal on Enter from a single-line field', async () => {
    mockSignage([PermissionId.signageread, PermissionId.signagemanage], {
      displays: [displayFixture()],
      scenes: [sceneFixture({ aspectRatio: { width: 16, height: 9 } })],
    });
    let posts = 0;
    server.use(
      http.post('*/api/v1/signage/displays', () => {
        posts += 1;
        return HttpResponse.json(displayFixture({ name: 'Workshop' }), { status: 201 });
      }),
    );
    renderRoute(<App />, '/signage');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pair display' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Pairing code'), 'k7f2qx{Enter}');
    expect(await within(dialog).findByText('Give the display a name')).toBeInTheDocument();
    expect(posts).toBe(0);
    await user.type(within(dialog).getByLabelText('Name'), 'Workshop');
    await user.selectOptions(within(dialog).getByLabelText('Scene 1'), 'Open days poster');
    await user.type(within(dialog).getByLabelText('Name'), '{Enter}');
    await waitFor(() => expect(posts).toBe(1));
    expect(await screen.findByRole('heading', { name: 'Entrance window' })).toBeInTheDocument();
  });

  it('uppercases the pairing code, strips spaces and caps it at six characters', async () => {
    mockSignage([PermissionId.signageread, PermissionId.signagemanage], { displays: [displayFixture()] });
    renderRoute(<App />, '/signage');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pair display' }));
    const dialog = await screen.findByRole('dialog');
    const code = within(dialog).getByLabelText('Pairing code');
    await user.type(code, 'k7f2qxzz');
    expect(code).toHaveValue('K7F2QX');
    await user.clear(code);
    await user.paste('k7f 2qx');
    expect(code).toHaveValue('K7F2QX');
  });

  it('says at the name field that another device has the name', async () => {
    mockSignage([PermissionId.signageread, PermissionId.signagemanage], {
      displays: [displayFixture()],
      scenes: [sceneFixture({ aspectRatio: { width: 16, height: 9 } })],
    });
    server.use(
      http.post('*/api/v1/signage/displays', () =>
        HttpResponse.json({ code: 'managed_device_name_taken', message: 'Taken' }, { status: 409 }),
      ),
    );
    renderRoute(<App />, '/signage');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pair display' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Pairing code'), 'k7f2qx');
    await user.type(within(dialog).getByLabelText('Name'), 'Firefox');
    await user.selectOptions(within(dialog).getByLabelText('Scene 1'), 'Open days poster');
    await user.click(within(dialog).getByRole('button', { name: 'Pair display' }));
    expect(await within(dialog).findByText(/Another display or device already has this name/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Name')).toBeInvalid();
    expect(within(dialog).queryByText('Display not paired')).not.toBeInTheDocument();
  });

  it.each([
    [422, { code: 'pairing_code_invalid', message: 'The code is not valid' }],
    [429, { code: 'rate_limited', message: 'Too many attempts' }],
  ])('answers a rejected code (%s) the same way', async (status, error) => {
    mockSignage([PermissionId.signageread, PermissionId.signagemanage], {
      displays: [displayFixture()],
      scenes: [sceneFixture({ aspectRatio: { width: 16, height: 9 } })],
    });
    server.use(http.post('*/api/v1/signage/displays', () => HttpResponse.json(error, { status })));
    renderRoute(<App />, '/signage');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pair display' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Pairing code'), 'AAAAAA');
    await user.type(within(dialog).getByLabelText('Name'), 'Workshop');
    await user.selectOptions(within(dialog).getByLabelText('Scene 1'), 'Open days poster');
    await user.click(within(dialog).getByRole('button', { name: 'Pair display' }));
    expect(await within(dialog).findByText(/This code was not accepted/)).toBeInTheDocument();
    expect(screen.queryByText('Too many attempts')).not.toBeInTheDocument();
  });

  it('requires at least one chosen scene before pairing', async () => {
    mockSignage([PermissionId.signageread, PermissionId.signagemanage], {
      displays: [displayFixture()],
      scenes: [sceneFixture({ aspectRatio: { width: 16, height: 9 } })],
    });
    let body: { defaultScenes?: unknown } | undefined;
    server.use(
      http.post('*/api/v1/signage/displays', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json(displayFixture({ name: 'Workshop' }), { status: 201 });
      }),
    );
    renderRoute(<App />, '/signage');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pair display' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Pairing code'), 'k7f2qx');
    await user.type(within(dialog).getByLabelText('Name'), 'Workshop');
    await user.click(within(dialog).getByRole('button', { name: 'Pair display' }));
    expect(await within(dialog).findByText('Choose a scene for every item')).toBeInTheDocument();
    expect(body).toBeUndefined();
    await user.click(within(dialog).getByRole('button', { name: 'Add scene' }));
    await user.selectOptions(within(dialog).getByLabelText('Scene 1'), 'Open days poster');
    await user.selectOptions(within(dialog).getByLabelText('Scene 2'), 'Open days poster');
    await user.click(within(dialog).getByRole('button', { name: 'Pair display' }));
    await waitFor(() =>
      expect(body?.defaultScenes).toEqual([
        { sceneId: ids.scene, seconds: 20, transition: 'fade' },
        { sceneId: ids.scene, seconds: 20, transition: 'fade' },
      ]),
    );
  });

  it('checks the code format before sending', async () => {
    mockSignage([PermissionId.signageread, PermissionId.signagemanage]);
    let posts = 0;
    server.use(
      http.post('*/api/v1/signage/displays', () => {
        posts += 1;
        return HttpResponse.json(displayFixture(), { status: 201 });
      }),
    );
    renderRoute(<App />, '/signage');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pair display' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Pairing code'), 'ABC10O');
    await user.click(within(dialog).getByRole('button', { name: 'Pair display' }));
    expect(await within(dialog).findByText('Enter the 6 characters shown on the screen')).toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it('deletes an active display from its card', async () => {
    mockSignage([PermissionId.signageread, PermissionId.signagemanage], { displays: [displayFixture()] });
    let deleted: unknown;
    server.use(
      http.delete('*/api/v1/signage/displays/:id', async ({ request }) => {
        deleted = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoute(<App />, '/signage');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Actions for Entrance window' }));
    await user.click(await screen.findByText('Delete', { selector: '.cds--overflow-menu-options__option-content' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleted).toEqual({ expectedVersion: 5 }));
  });

  it('hides the actions without signage.manage', async () => {
    mockSignage([PermissionId.signageread], { displays: [displayFixture()] });
    renderRoute(<App />, '/signage');
    await screen.findByRole('link', { name: 'Entrance window' });
    expect(screen.queryByRole('button', { name: /Actions for/ })).not.toBeInTheDocument();
  });

  it('shows the members of a group together and creates one', async () => {
    mockSignage([PermissionId.signageread, PermissionId.signagemanage], {
      displays: [displayFixture({ groupId: ids.group }), offline],
      groups: [
        groupFixture({ displayIds: [ids.display], pendingChanges: [{ kind: 'rule', name: '', change: 'added' }] }),
      ],
    });
    let body: unknown;
    server.use(
      http.post('*/api/v1/signage/groups', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(groupFixture({ name: 'Workshop' }), { status: 201 });
      }),
    );
    renderRoute(<App />, '/signage');
    const section = within(await screen.findByRole('region', { name: 'Hallway screens' }));
    expect(section.getByRole('link', { name: 'Entrance window' })).toBeInTheDocument();
    expect(section.queryByRole('link', { name: 'Laser room' })).not.toBeInTheDocument();
    const others = within(screen.getByRole('region', { name: 'Not in a group' }));
    expect(others.getByRole('link', { name: 'Laser room' })).toBeInTheDocument();
    expect(section.getByRole('link', { name: 'Hallway screens' })).toHaveAttribute(
      'href',
      `/signage/groups/${ids.group}`,
    );
    expect(section.getByText('1 unpublished change')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'New group' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'Workshop');
    await user.selectOptions(within(dialog).getByLabelText('Aspect ratio'), '9:16 (portrait)');
    await user.selectOptions(within(dialog).getByLabelText('Scene 1'), 'Open days poster');
    await user.click(within(dialog).getByRole('button', { name: 'Create group' }));
    await waitFor(() =>
      expect(body).toMatchObject({
        name: 'Workshop',
        aspectRatio: { width: 9, height: 16 },
        defaultScenes: [{ sceneId: ids.scene }],
      }),
    );
  });

  it('needs no headings without groups and leads to the screens in the other tab', async () => {
    mockSignage([PermissionId.signageread], { displays: [displayFixture()] });
    const { router } = renderRoute(<App />, '/signage');
    await screen.findByRole('link', { name: 'Entrance window' });
    expect(screen.queryByRole('region', { name: 'Not in a group' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New group' })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Screens' }));
    expect(router.state.location.pathname).toBe('/signage/content');
    expect(await screen.findByRole('link', { name: 'Open days poster' })).toBeInTheDocument();
  });

  it('pairs into a group of the same ratio without default scenes', async () => {
    mockSignage([PermissionId.signageread, PermissionId.signagemanage], {
      displays: [displayFixture()],
      groups: [groupFixture()],
    });
    let body: unknown;
    server.use(
      http.post('*/api/v1/signage/displays', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(displayFixture({ name: 'Workshop' }), { status: 201 });
      }),
    );
    renderRoute(<App />, '/signage');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pair display' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Pairing code'), 'k7f2qx');
    await user.type(within(dialog).getByLabelText('Name'), 'Workshop');
    // The group has the ratio 9:16, so it is not offered for the default 16:9.
    expect(within(dialog).queryByRole('option', { name: 'Hallway screens' })).not.toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('Aspect ratio'), '9:16 (portrait)');
    await user.selectOptions(await within(dialog).findByLabelText('Group'), 'Hallway screens');
    expect(within(dialog).queryByLabelText('Scene 1')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Pair display' }));
    await waitFor(() =>
      expect(body).toMatchObject({
        name: 'Workshop',
        aspectRatio: { width: 9, height: 16 },
        groupId: ids.group,
        defaultScenes: [],
      }),
    );
  });
});
