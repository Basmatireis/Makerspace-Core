import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { colorFixture, ids, imageFixture, mockWebsite, postFixture } from './testFixtures';

const editor = [PermissionId.websiteread, PermissionId.websitemanage];
const publisher = [...editor, PermissionId.websitepublish];

describe('Website area', () => {
  it('is one page in the navigation, only with the read permission', async () => {
    mockWebsite([PermissionId.websiteread]);
    const { unmount } = renderRoute(<App />, '/website');
    expect(await screen.findByRole('link', { name: 'Neuer Drucker' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Website' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: 'New post' })).not.toBeInTheDocument();
    unmount();
    mockWebsite([PermissionId.signageread]);
    renderRoute(<App />, '/website/posts');
    await waitFor(() => expect(screen.queryByText('Neuer Drucker')).not.toBeInTheDocument());
    expect(screen.queryByRole('link', { name: 'Website' })).not.toBeInTheDocument();
  });

  it('creates a draft in two languages, written into the page', async () => {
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
    expect(screen.getByText('English missing')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'English' }));
    await user.type(screen.getByLabelText('Title (English)'), 'New printer');
    // A text missing in German leads back to the German side.
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Enter the German short text')).toBeInTheDocument();
    expect(body).toBeUndefined();
    await user.type(screen.getByLabelText('Short text for the overview (German)'), 'Er ist da.');
    await user.click(screen.getByRole('button', { name: 'Edit text (German)' }));
    await user.type(screen.getByLabelText('Text (German)'), 'Ab heute.');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(body).toEqual({
        title: { de: 'Neuer Drucker', en: 'New printer' },
        summary: { de: 'Er ist da.', en: null },
        body: { de: 'Ab heute.', en: null },
        linkLabel: null,
        linkUrl: null,
        colorId: ids.purple,
        bannerImageId: null,
        coverImageId: null,
        pattern: null,
      }),
    );
    // Without the right to publish the draft can be saved but not published.
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Neuer Drucker', level: 1 })).toBeInTheDocument(), {
      timeout: 5000,
    });
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
  });

  it('shows one new picture everywhere and deletes the old one', async () => {
    const old = '0192f6f8-743e-7c77-a349-cd07c3e8b132';
    const images = [imageFixture(), imageFixture({ id: old, name: 'alt.jpg' })];
    mockWebsite(editor, { posts: [postFixture({ coverImageId: old })], images });
    let body: Record<string, unknown> = {};
    let described: Record<string, unknown> = {};
    const deleted: unknown[] = [];
    server.use(
      http.post('*/api/v1/website/images', () => HttpResponse.json(imageFixture(), { status: 201 })),
      http.put('*/api/v1/website/images/:id', async ({ request }) => {
        described = (await request.json()) as typeof described;
        return HttpResponse.json(imageFixture({ version: 2 }));
      }),
      http.delete('*/api/v1/website/images/:id', ({ params }) => {
        deleted.push(params.id);
        return new HttpResponse(null, { status: 204 });
      }),
      http.put('*/api/v1/website/posts/:id', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json(postFixture({ version: 4, coverImageId: ids.image, bannerImageId: ids.image }));
      }),
    );
    renderRoute(<App />, `/website/posts/${ids.post}`);
    const user = userEvent.setup();
    const file = new File(['x'], 'neu.jpg', { type: 'image/jpeg' });
    await user.upload(await screen.findByLabelText('Picture file'), file);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
    await user.type(screen.getByLabelText('What the picture shows'), 'Ein Drucker');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(body).toMatchObject({ bannerImageId: ids.image, coverImageId: ids.image }));
    expect(described).toMatchObject({ expectedVersion: 1, name: 'purple.jpg', alt: { de: 'Ein Drucker', en: null } });
    await waitFor(() => expect(deleted).toEqual([old]));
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
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(body.pattern).toBe('community'));
  });

  it('publishes a post with its version', async () => {
    mockWebsite(publisher);
    let body: { expectedVersion?: number; publishedAt?: string } = {};
    server.use(
      http.put('*/api/v1/website/posts/:id', () =>
        HttpResponse.json(postFixture({ version: 4, title: { de: 'Neuer Drucker!', en: null } })),
      ),
      http.put('*/api/v1/website/posts/:id/publication', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json(postFixture({ version: 5, publishedAt: body.publishedAt ?? null }));
      }),
    );
    renderRoute(<App />, `/website/posts/${ids.post}`);
    const user = userEvent.setup();
    // What is still unsaved is saved first.
    await user.type(await screen.findByLabelText('Title (German)'), '!');
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Publish now' }));
    expect(await screen.findByRole('button', { name: 'Take offline' })).toBeInTheDocument();
    expect(body.expectedVersion).toBe(4);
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
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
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
});
