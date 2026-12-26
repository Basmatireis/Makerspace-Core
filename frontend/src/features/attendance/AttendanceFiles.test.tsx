import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PermissionId, type Visit } from '../../api/generated/models';
import { App } from '../../app/App';
import { currentUserFixture } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const visit: Visit = {
  id: '01995ea6-6d00-7000-8000-000000000301',
  personId: '01995ea6-6d00-7000-8000-000000000302',
  displayName: 'Grace Hopper',
  checkedInAt: '2026-10-11T08:00:00Z',
  checkedOutAt: null,
  status: 'checked_in',
  checkInMethod: 'email_code',
  checkOutMethod: null,
  admissionDecision: 'admitted',
  correctionReason: null,
  version: 1,
};
const fileId = '01995ea6-6d00-7000-8000-000000000310';

function serve(permissions: PermissionId[]) {
  const requested = { files: 0 };
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/visits', () => HttpResponse.json({ items: [visit] })),
    http.get('*/api/v1/visit-files', () => {
      requested.files += 1;
      return HttpResponse.json({
        items: [
          {
            id: fileId,
            visitId: visit.id,
            fileName: 'rocket.stl',
            contentType: 'model/stl',
            sizeBytes: 3_500_000,
            uploadedAt: '2026-10-11T08:30:00Z',
            source: 'phone',
          },
        ],
      });
    }),
  );
  return requested;
}

describe('Uploaded files on the attendance page', () => {
  it('counts them in the list and offers them for download to people holding visit_files.read', async () => {
    serve([PermissionId.attendanceread, PermissionId.visit_filesread]);
    const user = userEvent.setup();
    renderRoute(<App />, '/attendance');

    const row = (await screen.findByText('Grace Hopper')).closest('tr') as HTMLElement;
    expect(await within(row).findByText('1 file')).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: /Grace Hopper/ }));

    const files = await screen.findByRole('list', { name: 'Files of Grace Hopper' });
    expect(within(files).getByText('rocket.stl')).toBeInTheDocument();
    expect(within(files).getByText(/3\.5 MB/)).toBeInTheDocument();
    expect(within(files).getByRole('link', { name: 'Download rocket.stl' })).toHaveAttribute(
      'href',
      `/api/v1/visit-files/${fileId}/content`,
    );
  });

  it('asks for no files without the permission', async () => {
    const requested = serve([PermissionId.attendanceread]);
    renderRoute(<App />, '/attendance');

    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.queryByText('1 file')).not.toBeInTheDocument();
    expect(requested.files).toBe(0);
  });

  it('asks before a check-out that deletes files and names them', async () => {
    serve([PermissionId.attendanceread, PermissionId.attendanceassist, PermissionId.visit_filesread]);
    let checkedOut = false;
    server.use(
      http.post('*/api/v1/visits/:visitId/check-out', () => {
        checkedOut = true;
        return HttpResponse.json({ ...visit, status: 'checked_out' });
      }),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/attendance');

    expect(await screen.findByText('1 file')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check out Grace Hopper' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Check out Grace Hopper?' });
    expect(within(dialog).getByText('1 file will be deleted: rocket.stl.')).toBeInTheDocument();
    expect(checkedOut).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Check out' }));
    await waitFor(() => expect(checkedOut).toBe(true));
  });

  it('says that the files are unknown and still asks when they cannot be loaded', async () => {
    serve([PermissionId.attendanceread, PermissionId.attendanceassist, PermissionId.visit_filesread]);
    server.use(
      http.get('*/api/v1/visit-files', () =>
        HttpResponse.json(
          { code: 'internal_error', message: 'Internal error', details: {}, requestId: 'r' },
          { status: 500 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/attendance');

    expect(
      await screen.findByText('Uploaded files could not be loaded', undefined, { timeout: 5_000 }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check out Grace Hopper' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Check out Grace Hopper?' });
    expect(within(dialog).getByText(/Files they uploaded during this visit will be deleted/)).toBeInTheDocument();
  });
});
