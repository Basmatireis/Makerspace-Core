import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { colorFixture, ids, materialFixture, mockWebsite, postFixture } from './testFixtures';

const editor = [PermissionId.websiteread, PermissionId.websitemanage];
const publisher = [...editor, PermissionId.websitepublish];

describe('Website area', () => {
  it('is in the navigation only with the read permission', async () => {
    mockWebsite([PermissionId.websiteread]);
    const { unmount } = renderRoute(<App />, '/website/posts');
    expect(await screen.findByRole('link', { name: 'Neuer Drucker' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Images & colours' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New post' })).not.toBeInTheDocument();
    unmount();
    mockWebsite([PermissionId.signageread]);
    renderRoute(<App />, '/website/posts');
    await waitFor(() => expect(screen.queryByText('Neuer Drucker')).not.toBeInTheDocument());
    expect(screen.queryByRole('link', { name: 'Images & colours' })).not.toBeInTheDocument();
  });

  it('creates a draft and leaves the colour and address to the server', async () => {
    mockWebsite(editor);
    let body: unknown;
    server.use(
      http.post('*/api/v1/website/posts', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(postFixture(), { status: 201 });
      }),
    );
    renderRoute(<App />, '/website/posts/new');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Title (German)'), 'Neuer Drucker');
    await user.type(screen.getByLabelText('Title (English, optional)'), 'New printer');
    await user.type(screen.getByLabelText('Short text (German)'), 'Er ist da.');
    await user.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(await screen.findByText('Enter the German text')).toBeInTheDocument();
    expect(body).toBeUndefined();
    await user.type(screen.getByLabelText('Text (German)'), 'Ab heute.');
    await user.click(screen.getByRole('button', { name: 'Create draft' }));
    await waitFor(() =>
      expect(body).toEqual({
        title: { de: 'Neuer Drucker', en: 'New printer' },
        summary: { de: 'Er ist da.', en: null },
        body: { de: 'Ab heute.', en: null },
        linkLabel: null,
        linkUrl: null,
        bannerImageId: null,
        coverImageId: null,
        pattern: null,
      }),
    );
    // Without the right to publish the draft can be saved but not published.
    // The draft then opens on its own page, which can render more than once while its data settles; check the title
    // again on each try instead of holding on to an element that may be replaced.
    await waitFor(
      () => {
        expect(screen.getByRole('heading', { name: 'Neuer Drucker' })).toBeInTheDocument();
        expect(screen.queryByText('Create the draft first, then publish or plan it.')).not.toBeInTheDocument();
      },
      { timeout: 5000 },
    );
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
  });

  it('chooses the pattern of a post without a picture', async () => {
    mockWebsite(editor);
    let body: { pattern?: unknown } = {};
    server.use(
      http.get('*/api/v1/website/colors', () => HttpResponse.json({ items: [colorFixture({ defaultImageId: null })] })),
      http.put('*/api/v1/website/posts/:id', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json(postFixture({ version: 4, pattern: 'community' }));
      }),
    );
    renderRoute(<App />, `/website/posts/${ids.post}`);
    const user = userEvent.setup();
    const select = await screen.findByRole('combobox', { name: /Pattern/ });
    expect(select).toHaveTextContent('Automatic, by title');
    await user.click(select);
    await user.click(screen.getByRole('option', { name: 'Community' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(body.pattern).toBe('community'));
  });

  it('publishes a post with its version', async () => {
    mockWebsite(publisher);
    let body: { expectedVersion?: number; publishedAt?: string } = {};
    server.use(
      http.put('*/api/v1/website/posts/:id/publication', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json(postFixture({ version: 4, publishedAt: body.publishedAt ?? null }));
      }),
    );
    renderRoute(<App />, `/website/posts/${ids.post}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Publish now' }));
    expect(await screen.findByRole('button', { name: 'Withdraw' })).toBeInTheDocument();
    expect(body.expectedVersion).toBe(3);
    expect(Math.abs(Date.parse(body.publishedAt ?? '') - Date.now())).toBeLessThan(10_000);
  });

  it('shows a published post read-only to somebody who may not publish', async () => {
    mockWebsite(editor, { posts: [postFixture({ publishedAt: '2026-10-19T08:00:00Z' })] });
    renderRoute(<App />, `/website/posts/${ids.post}`);
    expect(await screen.findByLabelText('Title (German)')).toHaveAttribute('readonly');
    expect(screen.getByText('Read only')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('offers the current version after somebody else changed the post', async () => {
    mockWebsite(publisher);
    server.use(
      http.put('*/api/v1/website/posts/:id', () =>
        HttpResponse.json({ code: 'stale_write', message: 'Stale' }, { status: 409 }),
      ),
    );
    renderRoute(<App />, `/website/posts/${ids.post}`);
    const user = userEvent.setup();
    const title = await screen.findByLabelText('Title (German)');
    await user.type(title, '!');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(await screen.findByRole('button', { name: 'Load current version' }));
    await waitFor(() => expect(screen.getByLabelText('Title (German)')).toHaveValue('Neuer Drucker'));
  });

  it('marks the notice the website shows now', async () => {
    mockWebsite(publisher);
    renderRoute(<App />, '/website/notices');
    const row = await screen.findByRole('row', { name: /Weihnachtspause/ });
    expect(within(row).getByText('Active')).toBeInTheDocument();
    expect(within(row).getByText('On the website now')).toBeInTheDocument();
  });

  it('hides one article of a type that shows everything', async () => {
    mockWebsite(publisher, { material: materialFixture(true) });
    let body: unknown;
    server.use(
      http.put('*/api/v1/website/material/articles/:id', async ({ request, params }) => {
        body = { id: params.id, ...((await request.json()) as object) };
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoute(<App />, '/website/material');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /PLA.*2 of 2 on the website/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Rot · Maker' }));
    await waitFor(() => expect(body).toEqual({ id: ids.red, shown: false, publicName: null }));
  });

  it('translates a material type and its variants', async () => {
    mockWebsite(publisher, { material: materialFixture(true) });
    let body: unknown;
    server.use(
      http.put('*/api/v1/website/material/types/:id/names', async ({ request, params }) => {
        body = { id: params.id, ...((await request.json()) as object) };
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoute(<App />, '/website/material');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /PLA.*on the website/ }));
    await user.click(screen.getByRole('button', { name: 'Names of the type and its variants' }));
    await user.type(await screen.findByLabelText('Matte (German)'), 'Matt');
    await user.type(screen.getByLabelText('Matte (English, optional)'), 'Matte');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(body).toEqual({
        id: ids.type,
        publicName: null,
        variants: [{ id: ids.variant, publicName: { de: 'Matt', en: 'Matte' } }],
      }),
    );
  });

  it('does not let somebody without the right to publish change the material', async () => {
    mockWebsite(editor);
    renderRoute(<App />, '/website/material');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /PLA.*on the website/ }));
    expect(screen.getByRole('checkbox', { name: 'Rot · Maker' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'New group' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Names? of the type/ })).not.toBeInTheDocument();
  });

  it('saves a device with its linked machine and material group', async () => {
    mockWebsite(editor);
    let body: Record<string, unknown> = {};
    server.use(
      http.put('*/api/v1/website/devices/:id', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json({ code: 'internal_error', message: 'Stop here' }, { status: 500 });
      }),
    );
    renderRoute(<App />, `/website/devices/${ids.device}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add idea' }));
    await user.type(screen.getByLabelText('Idea 1 (German)'), 'Ersatzteile');
    await waitFor(() => expect(screen.getByLabelText('Material')).toHaveValue(ids.group));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(body).toMatchObject({
        expectedVersion: 2,
        ideas: [{ de: 'Ersatzteile', en: null }],
        machineIds: [ids.machine],
        materialGroupId: ids.group,
        published: false,
      }),
    );
    expect(await screen.findByText('Stop here')).toBeInTheDocument();
  });

  it('lists what still uses an image instead of deleting it', async () => {
    mockWebsite(editor);
    server.use(
      http.delete('*/api/v1/website/images/:id', () =>
        HttpResponse.json(
          {
            code: 'website_in_use',
            message: 'In use',
            details: { references: [{ kind: 'post', id: ids.post, name: 'Neuer Drucker' }] },
          },
          { status: 409 },
        ),
      ),
    );
    renderRoute(<App />, '/website/images');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^purple\.jpg/ }));
    await user.click(await screen.findByRole('button', { name: 'Delete image' }));
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('link', { name: 'Neuer Drucker' })).toHaveAttribute(
      'href',
      `/website/posts/${ids.post}`,
    );
  });
});
