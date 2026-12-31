import { TrashCan } from '@carbon/icons-react';
import {
  Button,
  IconButton,
  InlineNotification,
  Modal,
  StructuredListBody,
  StructuredListCell,
  StructuredListHead,
  StructuredListRow,
  StructuredListWrapper,
  Tag,
  TextInput,
} from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { addEventAttendee, cancelEventAttendee } from '../../../api/generated/events/events';
import type { Event, EventAttendance, EventAttendee } from '../../../api/generated/models';
import type { PersonChoice } from '../../users/personAddress';
import { PersonCombo } from '../components/PersonCombo';
import { eventMutationMessage } from '../errors';
import { invalidateEvents } from '../queries';

const SOURCE: Record<EventAttendee['source'], string> = {
  member: 'Member',
  public: 'Public page',
  staff_entry: 'Added by the team',
};

const attendeeName = (attendee: EventAttendee) =>
  attendee.isAnonymous
    ? 'Anonymous'
    : [attendee.firstName, attendee.lastName].filter(Boolean).join(' ') || 'Personal data erased';

/** Who registered for one registration; organizers add people and remove registrations here. */
export function AttendeesDialog({
  event,
  name,
  attendance,
  canManage,
  onClose,
}: {
  event: Event;
  name: string;
  attendance: EventAttendance;
  canManage: boolean;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [person, setPerson] = useState<PersonChoice | null>(null);
  const [guest, setGuest] = useState({ firstName: '', lastName: '', email: '' });
  const [byName, setByName] = useState(false);
  const run = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: async () => {
      await invalidateEvents(client);
      setPerson(null);
      setGuest({ firstName: '', lastName: '', email: '' });
    },
  });
  const attendees = attendance.attendees ?? [];
  const add = () =>
    run.mutate(() =>
      addEventAttendee(
        event.id,
        attendance.id,
        byName
          ? { firstName: guest.firstName.trim(), lastName: guest.lastName.trim(), email: guest.email.trim() }
          : { personId: person?.id ?? null },
      ),
    );
  const canAdd = byName
    ? guest.firstName.trim() && guest.lastName.trim() && guest.email.includes('@')
    : Boolean(person);
  const places =
    attendance.capacity == null
      ? `${attendance.attendeeCount} registered`
      : `${attendance.attendeeCount} of ${attendance.capacity} places taken`;
  return (
    <Modal open passiveModal size="md" modalHeading="Attendees" modalLabel={name} onRequestClose={onClose}>
      <div className="ev-stack">
        <p className="ev-secondary">{places}</p>
        {run.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Not saved"
            subtitle={eventMutationMessage(run.error)}
          />
        )}
        {attendance.attendees == null ? (
          <p className="ev-secondary">You can see how many registered, not who.</p>
        ) : attendees.length === 0 ? (
          <p className="ev-secondary">Nobody has registered yet.</p>
        ) : (
          <StructuredListWrapper isCondensed aria-label="Attendees">
            <StructuredListHead>
              <StructuredListRow head>
                <StructuredListCell head>Name</StructuredListCell>
                <StructuredListCell head>Registered via</StructuredListCell>
                <StructuredListCell head>
                  <span className="cds--visually-hidden">Actions</span>
                </StructuredListCell>
              </StructuredListRow>
            </StructuredListHead>
            <StructuredListBody>
              {attendees.map((attendee) => (
                <StructuredListRow key={attendee.id}>
                  <StructuredListCell>
                    {attendeeName(attendee)}
                    {attendee.email && <div className="ev-secondary">{attendee.email}</div>}
                  </StructuredListCell>
                  <StructuredListCell>
                    <Tag size="sm" type={attendee.source === 'public' ? 'teal' : 'cool-gray'}>
                      {SOURCE[attendee.source]}
                    </Tag>
                  </StructuredListCell>
                  <StructuredListCell>
                    {canManage && (
                      <IconButton
                        kind="ghost"
                        size="sm"
                        label={`Remove ${attendeeName(attendee)}`}
                        disabled={run.isPending}
                        onClick={() => run.mutate(() => cancelEventAttendee(event.id, attendee.id))}
                      >
                        <TrashCan />
                      </IconButton>
                    )}
                  </StructuredListCell>
                </StructuredListRow>
              ))}
            </StructuredListBody>
          </StructuredListWrapper>
        )}
        {canManage && (
          <div className="ev-stack ev-attendees__add">
            {byName ? (
              <div className="ev-attendees__guest">
                <TextInput
                  id="ev-attendee-first"
                  labelText="First name"
                  value={guest.firstName}
                  onChange={(e) => setGuest({ ...guest, firstName: e.target.value })}
                />
                <TextInput
                  id="ev-attendee-last"
                  labelText="Last name"
                  value={guest.lastName}
                  onChange={(e) => setGuest({ ...guest, lastName: e.target.value })}
                />
                <TextInput
                  id="ev-attendee-email"
                  labelText="E-mail"
                  type="email"
                  value={guest.email}
                  onChange={(e) => setGuest({ ...guest, email: e.target.value })}
                />
              </div>
            ) : (
              <PersonCombo id="ev-attendee-person" titleText="Add a person" value={person} onChange={setPerson} />
            )}
            <div className="ev-inline">
              <Button size="sm" kind="tertiary" disabled={!canAdd || run.isPending} onClick={add}>
                Add attendee
              </Button>
              <Button size="sm" kind="ghost" onClick={() => setByName(!byName)}>
                {byName ? 'Pick a person instead' : 'Someone without an account'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
