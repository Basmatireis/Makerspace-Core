import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const visitId = '0192f6f8-743e-7c77-a349-cd07c3e8a941';
const fileId = '0192f6f8-743e-7c77-a349-cd07c3e8a950';
const linkId = '0192f6f8-743e-7c77-a349-cd07c3e8a960';
const limits = { maxFileBytes: 100_000_000, maxFiles: 10, allowedExtensions: ['stl', 'pdf'] };

function mockKiosk(visitorUploadsEnabled: boolean) {
  let files = [
    { id: fileId, fileName: 'bracket.stl', sizeBytes: 2_400_000, uploadedAt: '2026-11-30T10:15:00Z', source: 'phone' },
  ];
  const calls = { links: 0, deleted: [] as string[], listedLinks: [] as string[][], deletedLinks: [] as string[][] };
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
        staffToolsEnabled: false,
        visitorUploadsEnabled,
        notices: [],
      }),
    ),
    http.get('*/api/v1/terminal/presence', () =>
      HttpResponse.json({
        items: [{ visitId, displayName: 'Ada L.', checkedInAt: '2026-11-30T09:00:00Z' }],
        count: 1,
      }),
    ),
    http.post('*/api/v1/terminal/presence/:visitId/upload-links', () => {
      calls.links += 1;
      return HttpResponse.json(
        {
          id: linkId,
          url: 'https://makerspace.example/u/AbCdEfGhIjKlMnOpQrStUv',
          expiresAt: '2026-11-30T10:30:00Z',
          limits,
        },
        { status: 201 },
      );
    }),
    http.get('*/api/v1/terminal/presence/:visitId/files', ({ request }) => {
      const linkIds = new URL(request.url).searchParams.getAll('linkId');
      calls.listedLinks.push(linkIds);
      return HttpResponse.json({ items: linkIds.includes(linkId) ? files : [], limits });
    }),
    http.delete('*/api/v1/terminal/presence/:visitId/files/:fileId', ({ params, request }) => {
      calls.deleted.push(String(params.fileId));
      calls.deletedLinks.push(new URL(request.url).searchParams.getAll('linkId'));
      files = [];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}

describe('kiosk visitor uploads', () => {
  it('shows the QR code, the short link and the arriving files, each removable, without a file picker', async () => {
    const calls = mockKiosk(true);
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');

    expect(await screen.findByText('Tap your name to check out or upload files.')).toBeInTheDocument();
    await user.click(await screen.findByText('Ada L.'));
    // Anyone can tap a name, so the person screen lists no files and asks for none.
    const uploadButton = await screen.findByRole('button', { name: 'Upload files' });
    expect(screen.queryByText('bracket.stl')).not.toBeInTheDocument();
    expect(calls.listedLinks).toEqual([]);
    await user.click(uploadButton);

    expect(await screen.findByRole('heading', { name: 'Upload files · Ada L.' })).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'QR code for uploading files from your phone' })).toBeInTheDocument();
    expect(screen.getByText('makerspace.example/u/AbCdEfGhIjKlMnOpQrStUv')).toBeInTheDocument();
    expect(screen.getByText("Scan the code with your phone's camera.")).toBeInTheDocument();
    expect(screen.getByText('The code is valid for 15 minutes and only for your visit.')).toBeInTheDocument();
    expect(screen.getByText(/Up to 10 files, 100 MB each\. Accepted: STL, PDF\./)).toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(calls.links).toBe(1);

    const list = await screen.findByRole('list', { name: 'Uploaded files' }, { timeout: 5_000 });
    expect(within(list).getByText('bracket.stl')).toBeInTheDocument();
    expect(within(list).getByText(/2\.4 MB/)).toBeInTheDocument();
    // Only the files of the code on this screen are asked for and removed.
    expect(calls.listedLinks.at(-1)).toEqual([linkId]);
    await user.click(within(list).getByRole('button', { name: 'Remove bracket.stl' }));
    await waitFor(() => expect(calls.deleted).toEqual([fileId]));
    expect(calls.deletedLinks).toEqual([[linkId]]);
    expect(await screen.findByText('Waiting for files…')).toBeInTheDocument();
  });

  it('offers no upload where the tablet does not take visitor uploads', async () => {
    mockKiosk(false);
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');

    await user.click(await screen.findByText('Ada L.'));
    expect(await screen.findByRole('heading', { name: 'Ada L.' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload files' })).not.toBeInTheDocument();
    expect(screen.queryByText('bracket.stl')).not.toBeInTheDocument();
  });
});
