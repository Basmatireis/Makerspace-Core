import { FilterableMultiSelect, InlineNotification, Modal, Tag, TextArea } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { inviteToEvent } from '../../../api/generated/events/events';
import type { EventRole, InviteToEventResult } from '../../../api/generated/models';
import { useNotify } from '../../../app/toasts';
import { PersonCombo, type PersonChoice } from '../components/PersonCombo';
import { eventMutationMessage } from '../errors';
import { eventRolesQueryOptions, invalidateEvents } from '../queries';

const summary = (result: InviteToEventResult) => {
  const invited = result.invited === 1 ? '1 person invited' : `${result.invited} people invited`;
  return result.alreadyInvited
    ? `${invited}; ${result.alreadyInvited} ${result.alreadyInvited === 1 ? 'was' : 'were'} invited before`
    : invited;
};

/**
 * Invites people to an event by role, by name or both, with an optional message. Everyone who holds a picked role now
 * is invited; each newly invited person gets the "Someone is invited to an event" notification.
 */
export function InviteDialog({
  eventId,
  eventName,
  onClose,
}: {
  eventId: string;
  eventName: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const notify = useNotify();
  const roles = useQuery(eventRolesQueryOptions());
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [people, setPeople] = useState<PersonChoice[]>([]);
  const [message, setMessage] = useState('');
  const send = useMutation({
    mutationFn: () =>
      inviteToEvent(eventId, {
        roleIds,
        personIds: people.map((person) => person.id),
        message: message.trim() || null,
      }),
    onSuccess: async (result) => {
      await invalidateEvents(client);
      notify({ kind: 'success', title: 'Invitations sent', subtitle: summary(result) });
      onClose();
    },
  });
  // Inviting through the master role is refused: it would show who holds it.
  const roleItems: EventRole[] = (roles.data?.items ?? []).filter((role) => role.name !== 'master');
  return (
    <Modal
      open
      size="sm"
      modalHeading="Invite people"
      modalLabel={eventName}
      primaryButtonText={send.isPending ? 'Sending…' : 'Send invitations'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={send.isPending || roleIds.length + people.length === 0}
      onRequestClose={onClose}
      onRequestSubmit={() => send.mutate()}
    >
      <div className="ev-stack">
        {send.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Not sent"
            subtitle={eventMutationMessage(send.error)}
          />
        )}
        <FilterableMultiSelect<EventRole>
          id="ev-invite-roles"
          titleText="Roles"
          helperText="Everyone who holds one of these roles now. People who get the role later are not invited."
          placeholder="Pick roles"
          items={roleItems}
          itemToString={(item) => item?.name ?? ''}
          onChange={({ selectedItems }) => setRoleIds((selectedItems ?? []).map((item) => item.id))}
        />
        <PersonCombo
          id="ev-invite-person"
          titleText="People"
          value={null}
          onChange={(choice) => {
            if (choice && !people.some((person) => person.id === choice.id)) setPeople([...people, choice]);
          }}
        />
        {people.length > 0 && (
          <div className="ev-inline" aria-label="People to invite">
            {people.map((person) => (
              <Tag
                key={person.id}
                type="cool-gray"
                filter
                title={`Remove ${person.label}`}
                onClose={() => setPeople(people.filter((item) => item.id !== person.id))}
              >
                {person.label}
              </Tag>
            ))}
          </div>
        )}
        <TextArea
          id="ev-invite-message"
          labelText="Message (optional)"
          helperText="Shown in the notification as {message}."
          maxCount={500}
          enableCounter
          rows={3}
          value={message}
          onChange={(change) => setMessage(change.target.value)}
        />
      </div>
    </Modal>
  );
}
