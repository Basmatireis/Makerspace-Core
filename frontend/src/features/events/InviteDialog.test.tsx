import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type {
  EventInvitationPreview,
  InviteToEventRequest,
  PreviewEventInvitationRequest,
} from '../../api/generated/models';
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

const crew = { id: '0192f6f8-743e-7c77-a349-cd07c3e8b0ac', name: 'Crew' };
const jo = { personId: '0192f6f8-743e-7c77-a349-cd07c3e8b0c1', firstName: 'Jo', lastName: 'Adler' };
const kim = {
  personId: '0192f6f8-743e-7c77-a349-cd07c3e8b0c2',
  firstName: 'Kim',
  lastName: 'Berg',
  email: 'kim@example.test',
};

async function pickHelpers(preview: EventInvitationPreview) {
  const asked: PreviewEventInvitationRequest[] = [];
  server.use(
    http.get('*/api/v1/event-eligibility-roles', () => HttpResponse.json({ items: [helpers, crew] })),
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
  it('shows who is invited with their address and who is left out before sending', async () => {
    const user = await pickHelpers({ people: [jo, kim], alreadyInvited: 3, withoutAccess: 1 });
    await user.click(await screen.findByRole('button', { name: '2 people will be invited' }));
    const names = within(screen.getByRole('list', { name: 'Recipients' })).getAllByRole('checkbox');
    expect(names).toHaveLength(2);
    expect(names[1]).toHaveAccessibleName(/Kim Berg.*kim@example\.test/);
    expect(
      screen.getByText('Left out: 3 already invited, 1 without an account that can see events.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send invitations' })).toBeEnabled();
  });

  it('leaves out who is unticked', async () => {
    const user = await pickHelpers({ people: [jo, kim], alreadyInvited: 0, withoutAccess: 0 });
    const sent: InviteToEventRequest[] = [];
    server.use(
      http.post(`*/api/v1/events/${eventId}/invitations`, async ({ request }) => {
        sent.push((await request.json()) as InviteToEventRequest);
        return HttpResponse.json({ invited: 1, alreadyInvited: 0, withoutAccess: 0 });
      }),
    );
    await user.click(await screen.findByRole('button', { name: '2 people will be invited' }));
    await user.click(screen.getByRole('checkbox', { name: 'Everybody' }));
    expect(screen.getByRole('button', { name: '0 of 2 people will be invited' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send invitations' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /Jo Adler/ }));
    expect(screen.getByRole('button', { name: '1 of 2 people will be invited' })).toBeInTheDocument();
    // Who was unticked stays out also when the next preview fails.
    server.use(
      http.post(`*/api/v1/events/${eventId}/invitations/preview`, () => new HttpResponse(null, { status: 500 })),
    );
    await user.click(screen.getByRole('combobox', { name: /Roles/ }));
    await user.click(await screen.findByRole('option', { name: 'Crew' }));
    await screen.findByText(/Cannot tell who will be invited/);
    await user.click(screen.getByRole('button', { name: 'Send invitations' }));
    await waitFor(() =>
      expect(sent).toEqual([
        {
          attendanceId,
          roleIds: [helpers.id, crew.id],
          personIds: [],
          excludedPersonIds: [kim.personId],
          message: null,
        },
      ]),
    );
  });

  it('finds people in a long list and changes only those found', async () => {
    const more = Array.from({ length: 8 }, (_, index) => ({
      personId: `0192f6f8-743e-7c77-a349-cd07c3e8b1c${index}`,
      firstName: 'Lee',
      lastName: `Person ${index}`,
    }));
    const user = await pickHelpers({ people: [jo, kim, ...more], alreadyInvited: 0, withoutAccess: 0 });
    await user.click(await screen.findByRole('button', { name: '10 people will be invited' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search the people to invite' }), 'kim@');
    expect(within(screen.getByRole('list', { name: 'Recipients' })).getAllByRole('checkbox')).toHaveLength(1);
    await user.click(screen.getByRole('checkbox', { name: 'Everybody found' }));
    expect(screen.getByRole('button', { name: '9 of 10 people will be invited' })).toBeInTheDocument();
  });

  it('does not send when everybody is invited already', async () => {
    await pickHelpers({ people: [], alreadyInvited: 4, withoutAccess: 0 });
    expect(await screen.findByText('Nobody new to invite')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send invitations' })).toBeDisabled();
  });
});
