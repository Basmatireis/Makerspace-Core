import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const token = 'AbCdEfGhIjKlMnOpQrStUv';
const limits = { maxFileBytes: 1_000_000, maxFiles: 10, allowedExtensions: ['stl', 'pdf'] };

function mockLink() {
  const uploads: { name: string | null; type: string | null; size: number }[] = [];
  const files: { id: string; fileName: string; sizeBytes: number; uploadedAt: string }[] = [];
  server.use(
    http.get(`*/api/v1/public/visit-uploads/${token}`, () =>
      HttpResponse.json({ displayName: 'Ada L.', expiresAt: '2026-11-30T10:30:00Z', limits, fileCount: files.length }),
    ),
    http.get(`*/api/v1/public/visit-uploads/${token}/files`, () => HttpResponse.json({ items: files })),
    http.post(`*/api/v1/public/visit-uploads/${token}/files`, async ({ request }) => {
      const body = await request.arrayBuffer();
      const name = decodeURIComponent(request.headers.get('X-File-Name') ?? '');
      uploads.push({ name, type: request.headers.get('Content-Type'), size: body.byteLength });
      const file = {
        id: `0192f6f8-743e-7c77-a349-cd07c3e8a9${String(files.length).padStart(2, '0')}`,
        fileName: name,
        sizeBytes: body.byteLength,
        uploadedAt: '2026-11-30T10:16:00Z',
      };
      files.push(file);
      return HttpResponse.json(file, { status: 201 });
    }),
  );
  return uploads;
}

describe('phone upload page', () => {
  it('uploads the chosen files to the visit, refuses unaccepted types before sending and ends with Done', async () => {
    const uploads = mockLink();
    const user = userEvent.setup({ applyAccept: false });
    renderRoute(<App />, `/u/${token}`);

    expect(await screen.findByRole('heading', { name: 'Upload files for Ada L.' })).toBeInTheDocument();
    expect(screen.getByText(/Up to 10 files, 1 MB each\. Accepted: STL, PDF\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled();

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, [
      new File(['solid part'], 'Halter ä.stl', { type: 'model/stl' }),
      new File(['MZ'], 'tool.exe', { type: 'application/octet-stream' }),
    ]);

    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(uploads[0]).toEqual({ name: 'Halter ä.stl', type: 'application/octet-stream', size: 10 });
    expect(await screen.findByText('This kind of file is not accepted.')).toBeInTheDocument();
    expect(await screen.findByText(/Halter ä\.stl · /)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('heading', { name: 'All set' })).toBeInTheDocument();
  });

  it('says when the link is no longer valid', async () => {
    server.use(
      http.get(`*/api/v1/public/visit-uploads/${token}`, () =>
        HttpResponse.json(
          { code: 'upload_link_invalid', message: 'This upload link is no longer valid', requestId: 'r' },
          { status: 404 },
        ),
      ),
    );
    renderRoute(<App />, `/u/${token}`);
    expect(await screen.findByRole('heading', { name: 'Link no longer valid' })).toBeInTheDocument();
  });
});
