import { FilterableMultiSelect, InlineNotification, Modal, Select, SelectItem, Tag, TextArea } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { inviteToEvent } from '../../../api/generated/events/events';
import type { EventRole, InviteToEventResult } from '../../../api/generated/models';
import { useNotify } from '../../../app/toasts';
import { personLabel, type PersonChoice } from '../../users/personAddress';
import { PersonCombo } from '../components/PersonCombo';
import { eventMutationMessage } from '../errors';
import { eventInvitationPreviewQueryOptions, eventRolesQueryOptions, invalidateEvents } from '../queries';
import { InviteRecipients } from './InviteRecipients';

const summary = (result: InviteToEventResult) => {
  const parts = [result.invited === 1 ? '1 person invited' : `${result.invited} people invited`];
  if (result.alreadyInvited)
    parts.push(`${result.alreadyInvited} ${result.alreadyInvited === 1 ? 'was' : 'were'} invited before`);
  if (result.withoutAccess)
    parts.push(
      `${result.withoutAccess} ${result.withoutAccess === 1 ? 'role holder cannot' : 'role holders cannot'} see events`,
    );
  return parts.join('; ');
};

/**
 * Invites people to attend one registration (the whole event or a programme item) by role, by name or both, with an
 * optional message. Everyone who holds a picked role now is invited; each newly invited person gets the "Someone is
 * invited to an event" notification and may register even where the registration's rules would not let them.
 */
export function InviteDialog({
  eventId,
  attendanceId,
  label,
  targets,
  onClose,
}: {
  eventId: string;
  /** The registration preselected. */
  attendanceId: string;
  /** What the people are invited to, e.g. "Christmas party · Workshop". */
  label: string;
  /** Registrations to choose from; without them the invitation goes to `attendanceId`. */
  targets?: { id: string; label: string }[];
  onClose: () => void;
}) {
  const [target, setTarget] = useState(attendanceId);
  const client = useQueryClient();
  const notify = useNotify();
  const roles = useQuery(eventRolesQueryOptions());
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [people, setPeople] = useState<PersonChoice[]>([]);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [message, setMessage] = useState('');
  const send = useMutation({
    mutationFn: (excludedPersonIds: string[]) =>
      inviteToEvent(eventId, {
        attendanceId: target,
        roleIds,
        personIds: people.map((person) => person.id),
        excludedPersonIds,
        message: message.trim() || null,
      }),
    onSuccess: async (result) => {
      await invalidateEvents(client);
      notify({ kind: 'success', title: 'Invitations sent', subtitle: summary(result) });
      onClose();
    },
  });
  const picked = roleIds.length + people.length > 0;
  const preview = useQuery(
    eventInvitationPreviewQueryOptions(
      eventId,
      { attendanceId: target, roleIds, personIds: people.map((person) => person.id) },
      // Not asked again while sending: everybody would count as invited already until the dialog closes.
      picked && !send.isPending && !send.isSuccess,
    ),
  );
  // Without a preview (it failed) sending stays possible; the server checks the same things again.
  const reached = preview.data?.people ?? [];
  const nobodyNew = preview.isSuccess && reached.every((person) => excluded.has(person.personId));
  // Inviting through the master role is refused: it would show who holds it.
  const roleItems: EventRole[] = (roles.data?.items ?? []).filter((role) => role.name !== 'master');
  return (
    <Modal
      open
      size="sm"
      modalHeading="Invite people"
      modalLabel={label}
      primaryButtonText={send.isPending ? 'Sending…' : 'Send invitations'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={send.isPending || !picked || preview.isLoading || nobodyNew}
      onRequestClose={onClose}
      // All of them, also without a preview: who was unticked stays out.
      onRequestSubmit={() => send.mutate([...excluded])}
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
        {targets && targets.length > 1 && (
          <Select
            id="ev-invite-target"
            labelText="Invite to"
            value={target}
            onChange={(change) => setTarget(change.target.value)}
          >
            {targets.map((item) => (
              <SelectItem key={item.id} value={item.id} text={item.label} />
            ))}
          </Select>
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
          clearOnPick
          accepts={(choice) => !people.some((person) => person.id === choice.id)}
          value={null}
          onChange={(choice) => {
            if (!choice) return;
            setPeople([...people, choice]);
            // Named after having been left out: wanted after all.
            setExcluded(new Set([...excluded].filter((personId) => personId !== choice.id)));
          }}
        />
        {people.length > 0 && (
          <div className="ev-inline ev-invitees" aria-label="People to invite">
            {people.map((person) => (
              <Tag
                key={person.id}
                type="cool-gray"
                filter
                title={`Remove ${personLabel(person)}`}
                onClose={() => setPeople(people.filter((item) => item.id !== person.id))}
              >
                {personLabel(person)}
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
        <InviteRecipients picked={picked} preview={preview} excluded={excluded} onExcludedChange={setExcluded} />
      </div>
    </Modal>
  );
}
