import { Add, TrashCan } from '@carbon/icons-react';
import { Button, IconButton, Stack, Tag } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { deleteEventInvitation } from '../../api/generated/events/events';
import { InlineLoadingState } from '../../app/PageState';
import { InviteDialog } from './dialogs/InviteDialog';
import { eventMutationMessage } from './errors';
import { initials } from './home/model';
import { eventInvitationsQueryOptions, invalidateEvents } from './queries';

/** Who is invited to the event, with Invite people and Withdraw for organizers. */
export function InvitationsPanel({
  eventId,
  eventName,
  closed,
  draft,
}: {
  eventId: string;
  eventName: string;
  closed: boolean;
  /** Drafts take no invitations: invited people could not open them yet. */
  draft: boolean;
}) {
  const client = useQueryClient();
  const query = useQuery(eventInvitationsQueryOptions(eventId));
  const [inviting, setInviting] = useState(false);
  const withdraw = useMutation({
    mutationFn: (id: string) => deleteEventInvitation(eventId, id),
    onSuccess: () => invalidateEvents(client),
  });
  const items = query.data?.items ?? [];
  return (
    <Stack gap={5}>
      <section className="event-panel-heading">
        <div>
          <h2>Invitations</h2>
          <p>
            {draft
              ? 'Confirm the event to invite people.'
              : 'Invited people get a notification and see the event marked as invited in their list.'}
          </p>
        </div>
        {!closed && !draft && (
          <Button renderIcon={Add} size="sm" onClick={() => setInviting(true)}>
            Invite people
          </Button>
        )}
      </section>
      {withdraw.isError && <p className="ev-error">{eventMutationMessage(withdraw.error)}</p>}
      {query.isPending && <InlineLoadingState label="Loading invitations" />}
      {query.isSuccess && items.length === 0 && <p className="ev-secondary">Nobody is invited yet.</p>}
      {items.length > 0 && (
        <ul className="evl-people" aria-label="Invited people">
          {items.map((item) => {
            const name = `${item.firstName} ${item.lastName}`;
            return (
              <li key={item.id}>
                <i className="od-av">{initials(name)}</i>
                <span>{name}</span>
                {item.roleName && (
                  <Tag size="sm" type="cool-gray">
                    via {item.roleName}
                  </Tag>
                )}
                {!closed && (
                  <IconButton
                    kind="ghost"
                    size="sm"
                    label={`Withdraw the invitation of ${name}`}
                    disabled={withdraw.isPending}
                    onClick={() => withdraw.mutate(item.id)}
                  >
                    <TrashCan />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {inviting && <InviteDialog eventId={eventId} eventName={eventName} onClose={() => setInviting(false)} />}
    </Stack>
  );
}
