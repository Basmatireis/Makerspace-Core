import { http, HttpResponse } from 'msw';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionId, type MediaUse } from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { assetFixture, folderFixture, ids, mockSignage } from '../signage/testFixtures';

const lamp = '0190c0a0-0000-7000-8000-0000000000b2';
const events = '0190c0a0-0000-7000-8000-0000000000f2';
const manager = [PermissionId.signageread, PermissionId.signagecontentmanage];
const scene: MediaUse = { kind: 'scene', id: ids.scene, name: 'Open days poster' };
const display: MediaUse = { kind: 'display', id: ids.display, name: 'Entrance' };

const content = {
  assets: [
    assetFixture({ uses: [scene] }),
    assetFixture({ id: ids.video, kind: 'video', name: 'intro.mp4', contentType: 'video/mp4', durationMs: 90_000 }),
    assetFixture({ id: lamp, name: 'lamp.png', folderId: ids.folder }),
  ],
  folders: [folderFixture({ uses: [scene, display] }), folderFixture({ id: events, name: 'Events' })],
};

async function open(permissions: PermissionId[], path = '/signage/media') {
  mockSignage(permissions, content);
  renderRoute(<App />, path);
  await screen.findByRole('list', { name: 'Files' });
  return userEvent.setup({ applyAccept: false });
}
const files = () => within(screen.getByRole('list', { name: 'Files' }));
const details = () => within(screen.getByRole('complementary', { name: 'Details' }));

describe('Media page', () => {
  const matchMedia = window.matchMedia;
  afterEach(() => {
    window.matchMedia = matchMedia;
  });
  // The panel beside the list needs a wide window.
  const wide = () => {
    window.matchMedia = ((media: string) => ({ ...matchMedia(media), matches: media.includes('min-width') })) as never;
  };

  it('opens folders and shows where a file is used, read-only without the right to manage', async () => {
    wide();
    const user = await open([PermissionId.signageread]);
    expect(files().queryByRole('button', { name: /^lamp.png/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New folder' })).not.toBeInTheDocument();
    await user.click(files().getByRole('button', { name: /^poster.png/ }));
    expect(details().getByRole('link', { name: 'Open days poster' })).toHaveAttribute(
      'href',
      `/signage/scenes/${ids.scene}`,
    );
    expect(details().getByLabelText('Name')).toHaveAttribute('readonly');
    expect(details().queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Open lab/ }));
    await user.click(files().getByRole('button', { name: /^lamp.png/ }));
    expect(details().getAllByText(/through the folder/)).toHaveLength(2);
  });

  it('searches all folders and finds what nothing uses', async () => {
    const user = await open([PermissionId.signageread]);
    await user.type(screen.getByRole('searchbox'), 'lamp');
    expect(files().getByRole('button', { name: /^lamp.png/ })).toBeInTheDocument();
    expect(files().getAllByRole('listitem')).toHaveLength(1);
    await user.clear(screen.getByRole('searchbox'));
    await user.click(screen.getByRole('combobox', { name: 'Show' }));
    await user.click(screen.getByRole('option', { name: 'Not used' }));
    expect(files().getAllByRole('listitem')).toHaveLength(1);
    expect(files().getByRole('button', { name: /^intro.mp4/ })).toBeInTheDocument();
  });

  it('stores a new name when the field is left', async () => {
    wide();
    const user = await open(manager);
    const sent: unknown[] = [];
    server.use(
      http.put('*/api/v1/media/:id', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(assetFixture({ name: 'open-day.png', version: 2 }));
      }),
    );
    await user.click(files().getByRole('button', { name: /^poster.png/ }));
    await user.clear(details().getByLabelText('Name'));
    await user.type(details().getByLabelText('Name'), 'open-day.png{Enter}');
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(sent).toEqual([expect.objectContaining({ name: 'open-day.png', expectedVersion: 1 })]);
    expect(details().getByRole('button', { name: 'Delete' })).toBeDisabled();
  });

  it('stores a new name when the details of a narrow window are closed with Escape', async () => {
    const user = await open(manager);
    let sent: unknown;
    server.use(
      http.put('*/api/v1/media/:id', async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(assetFixture({ name: 'open-day.png', version: 2 }));
      }),
    );
    await user.click(files().getByRole('button', { name: /^poster.png/ }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.clear(dialog.getByLabelText('Name'));
    await user.type(dialog.getByLabelText('Name'), 'open-day.png{Escape}');
    await waitFor(() => expect(sent).toMatchObject({ name: 'open-day.png' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(files().getByRole('button', { name: /^poster.png/ })).toHaveFocus();
  });

  it('stores a caption in one language and keeps the other', async () => {
    wide();
    const caption = { de: 'Sticken.', en: '' };
    mockSignage(manager, { ...content, assets: [assetFixture({ caption })] });
    let sent: unknown;
    server.use(
      http.put('*/api/v1/media/:id', async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(assetFixture({ caption: { ...caption, en: 'Stitch.' }, version: 2 }));
      }),
    );
    renderRoute(<App />, '/signage/media');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^poster.png/ }));
    await user.type(details().getByLabelText('Caption (English)'), 'Stitch.{Enter}');
    await waitFor(() => expect(sent).toMatchObject({ caption: { de: 'Sticken.', en: 'Stitch.' } }));
  });

  it('moves the selected files and says that displays follow', async () => {
    const user = await open(manager);
    let body: unknown;
    server.use(
      http.post('*/api/v1/media/move', async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await user.click(screen.getByRole('checkbox', { name: 'Select poster.png' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select intro.mp4' }));
    const bar = within(screen.getByRole('toolbar', { name: 'Selected files' }));
    expect(bar.getByText('2 selected')).toBeInTheDocument();
    // One of them is used by a screen.
    expect(bar.getByRole('button', { name: 'Delete' })).toBeDisabled();
    await user.click(bar.getByRole('button', { name: 'Move' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('radio', { name: 'Open lab' }));
    await user.click(dialog.getByRole('button', { name: 'Move' }));
    expect(await screen.findByText('2 files moved to Open lab')).toBeInTheDocument();
    expect(screen.getByText(/follow by themselves/)).toBeInTheDocument();
    expect(body).toEqual({ ids: [ids.asset, ids.video], folderId: ids.folder });
  });

  it('moves a file dropped on a folder and uploads files from the computer there', async () => {
    await open(manager);
    let moved: unknown;
    let upload: Request | undefined;
    server.use(
      http.post('*/api/v1/media/move', async ({ request }) => {
        moved = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('*/api/v1/media', ({ request }) => {
        upload = request;
        return HttpResponse.json(assetFixture({ name: 'Plakat ü.png' }), { status: 201 });
      }),
    );
    const folder = screen.getByRole('button', { name: /^Events/ });
    fireEvent.dragStart(files().getByRole('button', { name: /^intro.mp4/ }));
    fireEvent.drop(folder, { dataTransfer: { files: [] } });
    await waitFor(() => expect(moved).toEqual({ ids: [ids.video], folderId: events }));
    fireEvent.drop(folder, {
      dataTransfer: { files: [new File([new Uint8Array(1234)], 'Plakat ü.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(upload).toBeDefined());
    expect(new URL(upload!.url).searchParams.get('folderId')).toBe(events);
    // The bytes go raw, with the name encoded.
    expect(upload!.headers.get('content-type')).toBe('application/octet-stream');
    expect(upload!.headers.get('x-file-name')).toBe(encodeURIComponent('Plakat ü.png'));
    expect(upload!.headers.get('x-file-content-type')).toBe('image/png');
  });

  it('refuses files that are too large or of another type before uploading', async () => {
    const user = await open(manager);
    const big = new File(['x'], 'huge.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 30 << 20 });
    await user.upload(screen.getByLabelText('Upload: files'), [big, new File(['x'], 'old.ttf', { type: 'font/ttf' })]);
    expect(await screen.findByText('2 files not uploaded')).toBeInTheDocument();
    expect(screen.getByText(/huge.png: Too large \(limit 20.0 MB\)/)).toBeInTheDocument();
  });

  it('creates a folder and opens it', async () => {
    const user = await open(manager);
    let body: unknown;
    const created = folderFixture({ id: '0190c0a0-0000-7000-8000-0000000000f3', name: 'Website' });
    server.use(
      http.post('*/api/v1/media/folders', async ({ request }) => {
        body = await request.json();
        server.use(
          http.get('*/api/v1/media', () =>
            HttpResponse.json({ items: content.assets, folders: [...content.folders, created] }),
          ),
        );
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    await user.click(screen.getByRole('button', { name: 'New folder' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name'), 'open lab');
    expect(dialog.getByText('A folder here already has this name')).toBeInTheDocument();
    await user.clear(dialog.getByLabelText('Name'));
    await user.type(dialog.getByLabelText('Name'), 'Website');
    await user.click(dialog.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText(/^No files directly in this folder yet/)).toBeInTheDocument();
    expect(body).toEqual({ name: 'Website', parentId: null });
  });

  it('keeps a folder that a slideshow shows', async () => {
    wide();
    mockSignage(manager, content);
    renderRoute(<App />, `/signage/media?folder=${ids.folder}`);
    expect(await screen.findByRole('button', { name: 'Remove folder' })).toBeDisabled();
    expect(details().getByRole('link', { name: 'Entrance' })).toHaveAttribute(
      'href',
      `/signage/displays/${ids.display}`,
    );
  });

  it('shows the reason when a file cannot be deleted', async () => {
    const user = await open(manager);
    server.use(
      http.delete('*/api/v1/media/:id', () =>
        HttpResponse.json({ code: 'media_in_use', message: 'The file is still used.' }, { status: 409 }),
      ),
    );
    await user.click(screen.getByRole('checkbox', { name: 'Select intro.mp4' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    await user.click(dialog.getByRole('button', { name: 'Delete' }));
    expect(await dialog.findByText('The file is still used.')).toBeInTheDocument();
  });
});
