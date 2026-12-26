import { useState } from 'react';
import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PermissionId } from '../../api/generated/models';
import { ToastProvider } from '../../app/toasts';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { assetFixture, folderFixture, ids, mockSignage } from '../signage/testFixtures';
import { MediaPicker } from './MediaPicker';

const auth = { permissions: [] as string[] };
vi.mock('../auth/auth', () => ({
  useCurrentUser: () => ({ permissions: auth.permissions, authentication: { reauthenticationRequired: [] } }),
}));

const second = '0190c0a0-0000-7000-8000-0000000000b2';

function Harness({ allowNone = false }) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <>
      <MediaPicker id="pick" labelText="Image" kind="image" value={value} onChange={setValue} allowNone={allowNone} />
      <output data-testid="value">{value ?? 'none'}</output>
    </>
  );
}

async function openDialog(permissions: PermissionId[], shown = false) {
  auth.permissions = permissions;
  mockSignage(permissions, {
    assets: [
      assetFixture(),
      assetFixture({ id: second, name: 'logo.png', folderId: ids.folder }),
      assetFixture({ id: ids.video, kind: 'video', name: 'clip.mp4' }),
    ],
    folders: [folderFixture({ uses: shown ? [{ kind: 'scene', id: ids.scene, name: 'Welcome' }] : [] })],
  });
  renderRoute(
    <ToastProvider>
      <Harness allowNone />
    </ToastProvider>,
  );
  const user = userEvent.setup({ applyAccept: false });
  await user.click(await screen.findByRole('button', { name: 'Choose picture' }));
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByRole('button', { name: /^poster.png/ });
  return { user, dialog };
}

describe('MediaPicker', () => {
  it('chooses a picture from a folder and removes it again', async () => {
    const { user, dialog } = await openDialog([PermissionId.signageread]);
    expect(within(dialog).queryByRole('button', { name: /^clip.mp4/ })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Upload here' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /^Open lab/ }));
    await user.click(within(dialog).getByRole('button', { name: /^logo.png/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Use picture' }));
    expect(screen.getByTestId('value')).toHaveTextContent(second);
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByTestId('value')).toHaveTextContent('none');
  });

  it('uploads into the open folder and chooses the new picture', async () => {
    const { user, dialog } = await openDialog([PermissionId.signageread, PermissionId.signagecontentmanage]);
    const created = assetFixture({ id: '0190c0a0-0000-7000-8000-0000000000c3', name: 'new.png', folderId: ids.folder });
    let request: Request | undefined;
    server.use(
      http.post('*/api/v1/media', ({ request: sent }) => {
        request = sent;
        server.use(
          http.get('*/api/v1/media', () =>
            HttpResponse.json({ items: [assetFixture(), created], folders: [folderFixture()] }),
          ),
        );
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    await user.click(within(dialog).getByRole('button', { name: /^Open lab/ }));
    await user.upload(
      within(dialog).getByLabelText('Upload here: files'),
      new File([new Uint8Array(10)], 'new.png', { type: 'image/png' }),
    );
    expect(await within(dialog).findByRole('button', { name: /^new.png/, pressed: true })).toBeInTheDocument();
    expect(new URL(request!.url).searchParams.get('folderId')).toBe(ids.folder);
    await user.click(within(dialog).getByRole('button', { name: 'Use picture' }));
    expect(screen.getByTestId('value')).toHaveTextContent(created.id);
  });

  it('refuses a file of another type and says why', async () => {
    const { user, dialog } = await openDialog([PermissionId.signageread, PermissionId.signagecontentmanage]);
    let posted = false;
    server.use(
      http.post('*/api/v1/media', () => {
        posted = true;
        return HttpResponse.json(assetFixture(), { status: 201 });
      }),
    );
    await user.upload(
      within(dialog).getByLabelText('Upload here: files'),
      new File(['x'], 'clip.mp4', { type: 'video/mp4' }),
    );
    expect(await screen.findByText(/clip.mp4: Use JPG, PNG or WebP/)).toBeInTheDocument();
    expect(posted).toBe(false);
  });

  it('lets website editors upload, but not into a folder a screen shows', async () => {
    const { user, dialog } = await openDialog([PermissionId.websiteread, PermissionId.websitemanage], true);
    expect(within(dialog).getByRole('button', { name: 'Upload here' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /^Open lab/ }));
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Upload here' })).not.toBeInTheDocument());
  });
});
