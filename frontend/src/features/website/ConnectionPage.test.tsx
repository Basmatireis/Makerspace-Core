import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PermissionId, type WebsiteConnection } from '../../api/generated/models';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { connectionFixture, mockWebsite } from './testFixtures';

function mockConnection(initial: WebsiteConnection) {
  let connection = initial;
  const calls: unknown[] = [];
  mockWebsite([PermissionId.websiteconnectionmanage]);
  server.use(
    http.get('*/api/v1/website/connection', () => HttpResponse.json(connection)),
    http.put('*/api/v1/website/connection', async ({ request }) => {
      const body = (await request.json()) as { address: string | null };
      calls.push(body);
      connection = {
        ...connection,
        address: body.address?.replace(/\/$/, '') ?? null,
        version: connection.version + 1,
      };
      return HttpResponse.json(connection);
    }),
    http.post('*/api/v1/website/connection/key', () => {
      calls.push('key');
      connection = { ...connection, keyCreatedAt: '2026-12-01T08:00:00Z' };
      return HttpResponse.json({ key: 'the-new-key', connection }, { status: 201 });
    }),
    http.delete('*/api/v1/website/connection/key', () => {
      calls.push('withdraw');
      connection = { ...connection, keyCreatedAt: null };
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}

describe('Website connection', () => {
  it('needs its own permission', async () => {
    mockWebsite([PermissionId.websiteread]);
    renderRoute(<App />, '/website/connection');
    expect(await screen.findByRole('link', { name: 'Images & colours' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Connection' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Address of the website')).not.toBeInTheDocument();
  });

  it('saves the first address at once and asks before removing it', async () => {
    const calls = mockConnection(connectionFixture({ address: null }));
    renderRoute(<App />, '/website/connection');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Address of the website'), 'www.example.org');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter https:// and the host, without a path')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Address of the website'));
    await user.type(screen.getByLabelText('Address of the website'), 'https://www.example.org/');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls).toEqual([{ address: 'https://www.example.org/', expectedVersion: 2 }]));
    await waitFor(() => expect(screen.getByLabelText('Address of the website')).toHaveValue('https://www.example.org'));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.clear(screen.getByLabelText('Address of the website'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(calls).toHaveLength(1);
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(calls[1]).toEqual({ address: null, expectedVersion: 3 }));
  });

  it('shows a new key until it is stored and withdraws it', async () => {
    const calls = mockConnection(connectionFixture());
    renderRoute(<App />, '/website/connection');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Replace key' }));
    expect(calls).toEqual([]);
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Replace' }));
    expect(await screen.findByText('the-new-key')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'I have stored the key' }));
    expect(screen.queryByText('the-new-key')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Withdraw key' }));
    await user.click(await screen.findByRole('button', { name: 'Withdraw' }));
    expect(await screen.findByText('There is no key yet.')).toBeInTheDocument();
    expect(calls).toEqual(['key', 'withdraw']);
  });
});
