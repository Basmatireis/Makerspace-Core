import '../../workinggroups/workinggroups.scss';
import { Add, Close, TrashCan } from '@carbon/icons-react';
import { Button, IconButton, TableToolbar, TableToolbarContent, TableToolbarSearch, Tag } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { deleteEventInvitation } from '../../../api/generated/events/events';
import type { Event, EventInvitation, EventInvitationResponse } from '../../../api/generated/models';
import { LoadingSkeleton } from '../../../app/LoadingSkeleton';
import { DetailPanel, DetailPanelHead, DetailPanelSection } from '../../../app/components/DetailPanel';
import { PanelFrame } from '../../../app/components/PanelFrame';
import { ErrorState } from '../../../app/PageState';
import { addressLine } from '../../users/personAddress';
import { PersonPhoto } from '../../users/PersonPhoto';
import { InviteDialog } from '../dialogs/InviteDialog';
import { eventMutationMessage } from '../errors';
import { fmtDate } from '../format';
import { accentOf, initials } from '../home/model';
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
      (!needle ||
        `${item.firstName} ${item.lastName} ${item.email ?? ''} ${item.roleName ?? ''}`.toLowerCase().includes(needle)),
  );
  const groups = targets
    .map((target) => ({ ...target, items: shown.filter((item) => item.attendanceId === target.id) }))
    .filter((group) => group.items.length > 0);

  const selected = items.find((item) => item.id === selectedId) ?? null;
  const tint = { '--evl-tint': accentOf(event.id, event.color) } as CSSProperties;

  return (
    <div className="od-split">
      <div className="od-main">
        <TableToolbar aria-label="Invitations toolbar">
          <TableToolbarContent>
            <TableToolbarSearch
              id="ev-invitation-search"
              labelText="Search invited people"
              placeholder="Search invited people or roles"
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
            Invitations go to a registration: let the event or a programme item take registrations in the schedule
            first.
          </p>
        )}
        {invitations.isPending && <LoadingSkeleton kind="table" label="Loading invitations" />}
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
            <div className="od-list evl-list" role="list" aria-label="Invited people">
              <div className="od-row od-row--head evl-row" aria-hidden="true">
                <span />
                <span>Invited</span>
                <span>Person</span>
                <span>Answer</span>
                <span />
              </div>
              {groups.map((group) => (
                <Fragment key={group.id}>
                  <div className="od-week" role="presentation">
                    <span>{group.label}</span>
                    <small>
                      {group.items.length} invited
                      {RESPONSES.map((entry) => {
                        const n = group.items.filter((item) => item.response === entry.key).length;
                        return n ? ` · ${n} ${entry.label.toLowerCase()}` : '';
                      }).join('')}
                    </small>
                  </div>
                  {group.items.map((item) => (
                    <InvitationRow
                      key={item.id}
                      item={item}
                      target={group.label}
                      tint={tint}
                      selected={item.id === selectedId}
                      onSelect={() => setSelectedId(item.id)}
                    />
                  ))}
                </Fragment>
              ))}
            </div>
          ))}
      </div>
      <PanelFrame
        label="Invitation details"
        open={Boolean(selected)}
        onClose={() => setSelectedId(null)}
        placeholder={<p>Select a person to view the invitation</p>}
      >
        {selected && (
          <DetailPanel className="od-detail">
            <DetailPanelHead
              title={`${selected.firstName} ${selected.lastName}`}
              meta={targets.find((target) => target.id === selected.attendanceId)?.label ?? 'Registration'}
              secondary={selected.roleName ? `Invited through ${selected.roleName}` : 'Invited by name'}
              helper={
                <>
                  {addressLine(selected)} <AnswerTag item={selected} />
                </>
              }
              media={<PersonPhoto person={selected} personId={selected.personId} />}
              actions={
                <IconButton kind="ghost" size="sm" label="Close" onClick={() => setSelectedId(null)}>
                  <Close />
                </IconButton>
              }
            />
            <DetailPanelSection title="Invitation">
              <dl className="evl-props">
                <div>
                  <dt>Invited</dt>
                  <dd>{fmtDate(selected.createdAt)}</dd>
                </div>
                <div>
                  <dt>Answer</dt>
                  <dd>
                    {RESPONSES.find((entry) => entry.key === selected.response)!.label}
                    {selected.respondedAt ? `, ${fmtDate(selected.respondedAt)}` : ''}
                  </dd>
                </div>
              </dl>
              {withdraw.isError && <p className="ev-error">{eventMutationMessage(withdraw.error)}</p>}
              {!closed && (
                <Button
                  kind="danger--ghost"
                  size="sm"
                  renderIcon={TrashCan}
                  disabled={withdraw.isPending}
                  onClick={() =>
                    withdraw.mutate(selected.id, {
                      onSuccess: () => setSelectedId(null),
                    })
                  }
                >
                  Withdraw invitation
                </Button>
              )}
              <p className="evl-policy-line">Withdrawing tells nobody. A registration the person already made stays.</p>
            </DetailPanelSection>
          </DetailPanel>
        )}
      </PanelFrame>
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

/**
 * The answer as a two-step bar like the to-do stages: invited, then answered. No answer fills the first step, an
 * acceptance turns both green and a refusal both red.
 */
function AnswerTrack({ item }: { item: EventInvitation }) {
  const response = RESPONSES.find((entry) => entry.key === item.response)!;
  const state = item.response === 'accepted' ? ' is-done' : item.response === 'declined' ? ' evl-track--no' : '';
  return (
    <span className={`wg-track evl-track${state}`} role="img" aria-label={`Answer: ${response.label}`}>
      <span className="wg-track__bar" aria-hidden="true">
        <i className={item.response === 'pending' ? 'is-now' : 'is-past'} />
        <i className={item.response === 'pending' ? '' : 'is-now'} />
      </span>
      <span className="wg-track__l" aria-hidden="true">
        {response.label}
        {item.respondedAt ? ` · ${fmtDate(item.respondedAt)}` : ''}
      </span>
    </span>
  );
}

function AnswerTag({ item }: { item: EventInvitation }) {
  const response = RESPONSES.find((entry) => entry.key === item.response)!;
  return (
    <Tag size="sm" type={response.tag}>
      {response.label}
    </Tag>
  );
}

function InvitationRow({
  item,
  target,
  tint,
  selected,
  onSelect,
}: {
  item: EventInvitation;
  target: string;
  tint: CSSProperties;
  selected: boolean;
  onSelect: () => void;
}) {
  const name = `${item.firstName} ${item.lastName}`;
  const state = item.response === 'accepted' ? 'ok' : item.response === 'declined' ? 'short' : 'neutral';
  const onKey = (press: KeyboardEvent) => {
    if (press.target === press.currentTarget && (press.key === 'Enter' || press.key === ' ')) {
      press.preventDefault();
      onSelect();
    }
  };
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Enter and Space open the row, like the click
    <div
      className={`od-row evl-row evl-tinted state-${state}${selected ? ' is-selected' : ''}`}
      style={tint}
      role="listitem"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard entry to the row's click action
      tabIndex={0}
      aria-current={selected ? 'true' : undefined}
      aria-label={`${name}, ${target}`}
      onClick={onSelect}
      onKeyDown={onKey}
    >
      <span className="od-date">
        <i className="od-av">{initials(name)}</i>
      </span>
      <span className="od-when">
        <b>{fmtDate(item.createdAt)}</b>
      </span>
      <span className="evl-what">
        <b>{name}</b>
        <small>{item.roleName ? `via ${item.roleName}` : 'Invited by name'}</small>
      </span>
      <span className="od-col">
        <AnswerTrack item={item} />
      </span>
      <span className="od-act" />
    </div>
  );
}
