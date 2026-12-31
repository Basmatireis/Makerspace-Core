import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type { EventInvitationPreview, PreviewEventInvitationRequest } from '../../api/generated/models';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { InviteDialog } from './dialogs/InviteDialog';
import { eventId } from './testData';

vi.mock('../auth/auth', async (original) => ({
  ...(await original<typeof import('../auth/auth')>()),
  useCurrentUser: () => ({ permissions: ['events.read', 'events.manage'] }),
}));

const attendanceId = '0192f6f8-743e-7c77-a349-cd07c3e8b0aa';
const helpers = { id: '0192f6f8-743e-7c77-a349-cd07c3e8b0ab', name: 'Helpers' };

async function pickHelpers(preview: EventInvitationPreview) {
  const asked: PreviewEventInvitationRequest[] = [];
  server.use(
    http.get('*/api/v1/event-eligibility-roles', () => HttpResponse.json({ items: [helpers] })),
    http.post(`*/api/v1/events/${eventId}/invitations/preview`, async ({ request }) => {
      asked.push((await request.json()) as PreviewEventInvitationRequest);
      return HttpResponse.json(preview);
    }),
  );
  renderRoute(<InviteDialog eventId={eventId} attendanceId={attendanceId} label="Party" onClose={vi.fn()} />);
  const user = userEvent.setup();
  expect(screen.getByText('Pick roles or people to see who is invited.')).toBeInTheDocument();
  expect(asked).toHaveLength(0);
  await user.click(screen.getByRole('combobox', { name: /Roles/ }));
  await user.click(await screen.findByRole('option', { name: 'Helpers' }));
  await waitFor(() => expect(asked).toEqual([{ attendanceId, roleIds: [helpers.id], personIds: [] }]));
  return user;
}

describe('Invite people', () => {
  it('shows how many people are invited, their names and who is left out before sending', async () => {
    const user = await pickHelpers({
      people: [
        { personId: '0192f6f8-743e-7c77-a349-cd07c3e8b0c1', firstName: 'Jo', lastName: 'Adler' },
        {
          personId: '0192f6f8-743e-7c77-a349-cd07c3e8b0c2',
          firstName: 'Kim',
          lastName: 'Berg',
          sharesName: true,
          email: 'kim@example.test',
        },
      ],
      alreadyInvited: 3,
      withoutAccess: 1,
    });
    await user.click(await screen.findByRole('button', { name: '2 people will be invited' }));
    const names = within(screen.getByRole('region', { name: 'People who will be invited' })).getAllByRole('listitem');
    expect(names.map((item) => item.textContent)).toEqual(['Jo Adler', 'Kim Berg · kim@example.test']);
    expect(
      screen.getByText('Left out: 3 already invited, 1 without an account that can see events.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send invitations' })).toBeEnabled();
  });

  it('does not send when everybody is invited already', async () => {
    await pickHelpers({ people: [], alreadyInvited: 4, withoutAccess: 0 });
    expect(await screen.findByText('Nobody new to invite')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send invitations' })).toBeDisabled();
  });
});
