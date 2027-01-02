import { afterEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { NotificationAlert } from '../../api/generated/models';
import { renderRoute } from '../../test/render';
import { ToastProvider } from '../../app/toasts';
import { server } from '../../test/server';
import {
  attendanceId,
  eventId,
  invitedAttendanceFixture,
  participationFixture,
  sessionFixture,
} from '../events/testData';
import { NotificationAlertHost } from './NotificationAlertHost';

const ids = ['0192f6f8-743e-7c77-a349-cd07c3e8b101', '0192f6f8-743e-7c77-a349-cd07c3e8b102'] as const;

function alert(overrides: Partial<NotificationAlert> = {}): NotificationAlert {
  return {
    id: ids[0],
    appearance: 'toast',
    level: 'info',
    title: 'Printer 7 reports 0300-0100',
    body: 'Please have a look.',
    link: null,
    button: { kind: 'none', label: null, link: null },
    toastSeconds: 5,
    onlyButtonCloses: false,
    allowLater: false,
    createdAt: '2026-11-06T10:00:00Z',
    ...overrides,
  };
}

/** Serves the poll and records the calls the views make. */
function mockPoll(poll: { fresh?: NotificationAlert[]; pinned?: NotificationAlert[] }) {
  const calls: string[] = [];
  server.use(
    http.get('*/api/v1/notifications/unread-count', () =>
      HttpResponse.json({ unreadCount: 1, fresh: poll.fresh ?? [], pinned: poll.pinned ?? [] }),
    ),
    http.post('*/api/v1/notifications/:id/:action', ({ params }) => {
      calls.push(`${String(params.action)} ${String(params.id)}`);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}

afterEach(() => vi.restoreAllMocks());

describe('Notification pop-ups, banners and dialogs', () => {
  it.each(['info', 'success', 'warning', 'error'] as const)(
    'shows a %s toast and reports it as seen',
    async (level) => {
      const calls = mockPoll({ fresh: [alert({ level })] });
      const view = renderRoute(<NotificationAlertHost />);
      const toast = await screen.findByText('Printer 7 reports 0300-0100');
      expect(toast.closest('.cds--toast-notification')).toHaveClass(`cds--toast-notification--${level}`);
      await waitFor(() => expect(calls).toEqual([`seen ${ids[0]}`]));
      view.unmount();
    },
  );

  it('closing a toast marks it read; a toast with a link button follows the link', async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const calls = mockPoll({
      fresh: [
        alert({
          button: { kind: 'link', label: 'Open machine', link: 'https://example.org/machine' },
          toastSeconds: 0,
        }),
      ],
    });
    renderRoute(<NotificationAlertHost />);
    await user.click(await screen.findByRole('button', { name: 'Open machine' }));
    expect(open).toHaveBeenCalledWith('https://example.org/machine', '_blank', 'noopener,noreferrer');
    await waitFor(() => expect(calls).toContain(`read ${ids[0]}`));
    await waitFor(() => expect(screen.queryByText('Printer 7 reports 0300-0100')).not.toBeInTheDocument());
  });

  it('follows an application path inside the app', async () => {
    const user = userEvent.setup();
    mockPoll({ pinned: [alert({ appearance: 'banner', button: { kind: 'link', label: null, link: '/machines/7' } })] });
    const view = renderRoute(<NotificationAlertHost />);
    await user.click(await screen.findByRole('button', { name: 'Open' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/machines/7'));
  });

  it('shows a pinned banner with a close icon, which marks it read', async () => {
    const user = userEvent.setup();
    const calls = mockPoll({ pinned: [alert({ appearance: 'banner', level: 'warning', body: 'Check the nozzle.' })] });
    renderRoute(<NotificationAlertHost />);
    const banner = (await screen.findByText('Check the nozzle.')).closest('.cds--actionable-notification');
    expect(banner).toHaveClass('cds--actionable-notification--warning');
    await user.click(screen.getByRole('button', { name: /close/i }));
    await waitFor(() => expect(calls).toContain(`read ${ids[0]}`));
    expect(screen.queryByText('Check the nozzle.')).not.toBeInTheDocument();
  });

  it('has no close icon when only the button may close a banner, and acknowledging calls the endpoint', async () => {
    const user = userEvent.setup();
    const calls = mockPoll({
      pinned: [
        alert({
          appearance: 'banner',
          level: 'error',
          onlyButtonCloses: true,
          button: { kind: 'acknowledge', label: null, link: null },
        }),
      ],
    });
    renderRoute(<NotificationAlertHost />);
    const acknowledge = await screen.findByRole('button', { name: 'Acknowledge' });
    expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument();
    await user.click(acknowledge);
    await waitFor(() => expect(calls).toContain(`acknowledge ${ids[0]}`));
    expect(calls).not.toContain(`read ${ids[0]}`);
    await waitFor(() => expect(screen.queryByText('Printer 7 reports 0300-0100')).not.toBeInTheDocument());
  });

  it('postpones a banner with "Remind me later"', async () => {
    const user = userEvent.setup();
    const calls = mockPoll({ pinned: [alert({ appearance: 'banner', allowLater: true })] });
    renderRoute(<NotificationAlertHost />);
    await user.click(await screen.findByRole('button', { name: 'Remind me later' }));
    await waitFor(() => expect(calls).toContain(`later ${ids[0]}`));
    expect(screen.queryByText('Printer 7 reports 0300-0100')).not.toBeInTheDocument();
  });

  it('shows a dialog whose button is the primary action, danger-styled for errors', async () => {
    const user = userEvent.setup();
    const calls = mockPoll({
      pinned: [
        alert({
          appearance: 'dialog',
          level: 'error',
          allowLater: true,
          onlyButtonCloses: true,
          button: { kind: 'acknowledge', label: 'I will take care of it', link: null },
        }),
      ],
    });
    renderRoute(<NotificationAlertHost />);
    const primary = await screen.findByRole('button', { name: 'I will take care of it' });
    expect(primary).toHaveClass('cds--btn--danger');
    expect(screen.getByText('Error')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.getByText('Printer 7 reports 0300-0100')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remind me later' }));
    await waitFor(() => expect(calls).toContain(`later ${ids[0]}`));
    await waitFor(() => expect(screen.queryByText('Printer 7 reports 0300-0100')).not.toBeInTheDocument());
  });

  it('shows one dialog at a time, the oldest first', async () => {
    const user = userEvent.setup();
    mockPoll({
      pinned: [
        alert({
          id: ids[1],
          appearance: 'dialog',
          title: 'Second',
          createdAt: '2026-11-06T10:05:00Z',
          button: { kind: 'ok', label: null, link: null },
        }),
        alert({ appearance: 'dialog', title: 'First', button: { kind: 'ok', label: null, link: null } }),
      ],
    });
    renderRoute(<NotificationAlertHost />);
    expect(await screen.findByText('First')).toBeInTheDocument();
    expect(screen.queryByText('Second')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'OK' }));
    expect(await screen.findByText('Second')).toBeInTheDocument();
  });

  it('renders nothing when the poll brings nothing', async () => {
    mockPoll({});
    const view = renderRoute(<NotificationAlertHost />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.container.querySelector('.app-toasts, .notification-banners')).toBeNull();
  });
});

describe('Event invitations on screen', () => {
  const link = `/events/${eventId}?invitation=${attendanceId}`;
  const invitation = (overrides: Partial<NotificationAlert> = {}) =>
    alert({
      appearance: 'dialog',
      title: 'Invitation: Repair café',
      body: 'Ada invited you.',
      link,
      button: { kind: 'ok', label: 'Okay', link: null },
      ...overrides,
    });

  function mockEvent(calls: string[], attendance = invitedAttendanceFixture(), acceptStatus = 201) {
    const later = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    const sessions = [sessionFixture({ startsAt: later(3), endsAt: later(3.1) })];
    server.use(
      http.get(`*/api/v1/events/${eventId}/participation`, () =>
        HttpResponse.json(participationFixture({ sessions, attendance: [attendance] })),
      ),
      http.post(`*/api/v1/events/${eventId}/attendance/${attendanceId}/:answer`, ({ params }) => {
        calls.push(String(params.answer));
        return params.answer === 'decline'
          ? new HttpResponse(null, { status: 204 })
          : HttpResponse.json({}, { status: acceptStatus });
      }),
    );
  }
  const show = () =>
    renderRoute(
      <ToastProvider>
        <NotificationAlertHost />
      </ToastProvider>,
    );

  it.each(['dialog', 'banner', 'toast'] as const)('is accepted right in the %s', async (appearance) => {
    const user = userEvent.setup();
    const item = invitation({ appearance, toastSeconds: 0, onlyButtonCloses: appearance !== 'toast' });
    const calls = mockPoll(appearance === 'toast' ? { fresh: [item] } : { pinned: [item] });
    mockEvent(calls);
    const view = show();
    await user.click(await screen.findByRole('button', { name: 'Accept' }));
    expect(await screen.findByText("You're coming")).toBeInTheDocument();
    await waitFor(() => expect(calls).toEqual(expect.arrayContaining(['register', `read ${ids[0]}`])));
    expect(screen.queryByText('Ada invited you.')).not.toBeInTheDocument();
    expect(view.router.state.location.pathname).toBe('/');
  });

  it('is declined in the dialog, and the answer acknowledges a rule that asks for it', async () => {
    const user = userEvent.setup();
    const calls = mockPoll({ pinned: [invitation({ button: { kind: 'acknowledge', label: null, link: null } })] });
    mockEvent(calls);
    show();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: 'Acknowledge' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Decline' }));
    expect(await screen.findByText('You declined')).toBeInTheDocument();
    await waitFor(() => expect(calls).toEqual(expect.arrayContaining(['decline', `acknowledge ${ids[0]}`])));
  });

  it('closes without an answer, also where only the button of the rule would close it', async () => {
    const user = userEvent.setup();
    const calls = mockPoll({ pinned: [invitation({ onlyButtonCloses: true })] });
    mockEvent(calls);
    show();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: 'Okay' })).not.toBeInTheDocument();
    // A key pressed while the dialog appears must not answer it.
    expect(within(dialog).getByRole('button', { name: 'Accept' })).not.toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(calls).toContain(`read ${ids[0]}`));
    expect(calls).not.toContain('register');
    expect(calls).not.toContain('decline');
    expect(screen.queryByText('Ada invited you.')).not.toBeInTheDocument();
  });

  it('opens the event from its title', async () => {
    const user = userEvent.setup();
    const calls = mockPoll({ pinned: [invitation()] });
    mockEvent(calls);
    const view = show();
    await user.click(await screen.findByRole('link', { name: 'Invitation: Repair café' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe(`/events/${eventId}`));
    expect(view.router.state.location.search).toBe(`?invitation=${attendanceId}`);
    await waitFor(() => expect(calls).toContain(`read ${ids[0]}`));
    expect(screen.queryByText('Ada invited you.')).not.toBeInTheDocument();
  });

  it('postpones with "Remind me later" where the rule offers it', async () => {
    const user = userEvent.setup();
    const calls = mockPoll({ pinned: [invitation({ allowLater: true })] });
    mockEvent(calls);
    show();
    await user.click(await screen.findByRole('button', { name: 'Remind me later' }));
    await waitFor(() => expect(calls).toContain(`later ${ids[0]}`));
  });

  it('stays open and says why when accepting fails', async () => {
    const user = userEvent.setup();
    const calls = mockPoll({ pinned: [invitation()] });
    mockEvent(calls, invitedAttendanceFixture(), 409);
    show();
    await user.click(await screen.findByRole('button', { name: 'Accept' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(calls).not.toContain(`read ${ids[0]}`);
  });

  it('offers no Accept when it is full, and nothing to answer once it was withdrawn', async () => {
    const calls = mockPoll({ pinned: [invitation()] });
    mockEvent(calls, invitedAttendanceFixture({ capacity: 1, attendeeCount: 1 }));
    const view = show();
    expect(await screen.findByText('Full')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeInTheDocument();
    view.unmount();

    mockEvent(calls, invitedAttendanceFixture({ invitation: null }));
    show();
    expect(await screen.findByText('Ada invited you.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Decline' })).not.toBeInTheDocument();
  });
});
