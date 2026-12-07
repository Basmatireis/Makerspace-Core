import { Add, TrashCan } from '@carbon/icons-react';
import { Button, IconButton, TableToolbar, TableToolbarContent, TableToolbarSearch, Tag } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { deleteEventInvitation } from '../../../api/generated/events/events';
import type { Event, EventInvitation, EventInvitationResponse } from '../../../api/generated/models';
import { ErrorState, InlineLoadingState } from '../../../app/PageState';
import { InviteDialog } from '../dialogs/InviteDialog';
import { eventMutationMessage } from '../errors';
import { fmtDate } from '../format';
import { initials } from '../home/model';
import { isClosed } from '../logic';
import {
  eventAttendanceQueryOptions,
  eventInvitationsQueryOptions,
  eventSessionsQueryOptions,
  eventShiftsQueryOptions,
  invalidateEvents,
} from '../queries';

const RESPONSES: { key: EventInvitationResponse; label: string; tag: 'green' | 'red' | 'gray' }[] = [
  { key: 'accepted', label: 'Accepted', tag: 'green' },
  { key: 'declined', label: 'Declined', tag: 'red' },
  { key: 'pending', label: 'No answer', tag: 'gray' },
];

/**
 * Who is invited to the event's registrations and how they answered: accepted (registered), declined, or no answer
 * yet. Organizers invite more people here or from a registration in the schedule, and withdraw invitations.
 */
export function InvitationsTab({ event }: { event: Event }) {
  const client = useQueryClient();
  const invitations = useQuery(eventInvitationsQueryOptions(event.id));
  const attendance = useQuery(eventAttendanceQueryOptions(event.id));
  const sessions = useQuery(eventSessionsQueryOptions(event.id));
  const shifts = useQuery(eventShiftsQueryOptions(event.id));
  const [search, setSearch] = useState('');
  const [response, setResponse] = useState<EventInvitationResponse | null>(null);
  const [inviting, setInviting] = useState(false);
  const withdraw = useMutation({
    mutationFn: (id: string) => deleteEventInvitation(event.id, id),
    onSuccess: () => invalidateEvents(client),
  });
  const closed = isClosed(event.status);
  const canInvite = event.status === 'confirmed';

  const targets = useMemo(() => {
    const sessionName = new Map((sessions.data?.items ?? []).map((item) => [item.id, item.name || 'Programme item']));
    const shiftName = new Map((shifts.data?.items ?? []).map((item) => [item.id, item.name]));
    return (attendance.data?.items ?? []).map((item) => ({
      id: item.id,
      label: item.sessionId
        ? (sessionName.get(item.sessionId) ?? 'Programme item')
        : item.shiftId
          ? (shiftName.get(item.shiftId) ?? 'Shift')
          : 'Whole event',
    }));
  }, [attendance.data, sessions.data, shifts.data]);

  const items = invitations.data?.items ?? [];
  const count = (key: EventInvitationResponse) => items.filter((item) => item.response === key).length;
  const needle = search.trim().toLowerCase();
  const shown = items.filter(
    (item) =>
      (!response || item.response === response) &&
      (!needle || `${item.firstName} ${item.lastName}`.toLowerCase().includes(needle)),
  );
  const groups = targets
    .map((target) => ({ ...target, items: shown.filter((item) => item.attendanceId === target.id) }))
    .filter((group) => group.items.length > 0);

  return (
    <div className="od-main">
      <TableToolbar aria-label="Invitations toolbar">
        <TableToolbarContent>
          <TableToolbarSearch
            id="ev-invitation-search"
            labelText="Search invited people"
            placeholder="Search invited people"
            persistent
            value={search}
            onChange={(_change, value) => setSearch(value ?? '')}
          />
          {RESPONSES.map((item) => (
            <Button
              key={item.key}
              kind="ghost"
              size="lg"
              className={response === item.key ? 'evl-filter is-on' : 'evl-filter'}
              aria-pressed={response === item.key}
              onClick={() => setResponse((value) => (value === item.key ? null : item.key))}
            >
              {item.label} ({count(item.key)})
            </Button>
          ))}
          {canInvite && targets.length > 0 && (
            <Button kind="primary" size="lg" renderIcon={Add} onClick={() => setInviting(true)}>
              Invite people
            </Button>
          )}
        </TableToolbarContent>
      </TableToolbar>
      {!canInvite && !closed && <p className="ev-secondary">Confirm the event to invite people.</p>}
      {canInvite && attendance.isSuccess && targets.length === 0 && (
        <p className="ev-secondary">
          Invitations go to a registration: let the event or a programme item take registrations in the schedule first.
        </p>
      )}
      {withdraw.isError && <p className="ev-error">{eventMutationMessage(withdraw.error)}</p>}
      {invitations.isPending && <InlineLoadingState label="Loading invitations" />}
      {invitations.isError && (
        <ErrorState
          title="Unable to load invitations"
          message="Check the connection and try again."
          onRetry={() => void invitations.refetch()}
        />
      )}
      {invitations.isSuccess &&
        (groups.length === 0 ? (
          <p className="wg-empty">{items.length ? 'Nothing matches.' : 'Nobody is invited yet.'}</p>
        ) : (
          groups.map((group) => (
            <section key={group.id} aria-labelledby={`ev-inv-${group.id}`}>
              <h3 id={`ev-inv-${group.id}`} className="wg-lweek">
                {group.label} <small>{group.items.length}</small>
              </h3>
              <ul className="evl-people" aria-label={`Invited to ${group.label}`}>
                {group.items.map((item) => (
                  <InvitationRow
                    key={item.id}
                    item={item}
                    closed={closed}
                    busy={withdraw.isPending}
                    onWithdraw={() => withdraw.mutate(item.id)}
                  />
                ))}
              </ul>
            </section>
          ))
        ))}
      {inviting && targets.length > 0 && (
        <InviteDialog
          eventId={event.id}
          attendanceId={targets[0].id}
          label={event.name}
          targets={targets}
          onClose={() => setInviting(false)}
        />
      )}
    </div>
  );
}

function InvitationRow({
  item,
  closed,
  busy,
  onWithdraw,
}: {
  item: EventInvitation;
  closed: boolean;
  busy: boolean;
  onWithdraw: () => void;
}) {
  const name = `${item.firstName} ${item.lastName}`;
  const response = RESPONSES.find((entry) => entry.key === item.response)!;
  return (
    <li>
      <i className="od-av">{initials(name)}</i>
      <span>
        {name}
        {item.roleName && <small className="ev-secondary"> · via {item.roleName}</small>}
      </span>
      <span className="evl-people__acts">
        <Tag size="sm" type={response.tag}>
          {response.label}
          {item.respondedAt ? ` · ${fmtDate(item.respondedAt)}` : ''}
        </Tag>
        {!closed && (
          <IconButton
            kind="ghost"
            size="sm"
            label={`Withdraw the invitation of ${name}`}
            disabled={busy}
            onClick={onWithdraw}
          >
            <TrashCan />
          </IconButton>
        )}
      </span>
    </li>
  );
}
