import './styles.scss';
import '../opendays/opendays.scss';
import './layout.scss';
import { Edit, Launch, Pin, PinFilled, Rocket } from '@carbon/icons-react';
import {
  Button,
  InlineNotification,
  Link as CarbonLink,
  OverflowMenu,
  OverflowMenuItem,
  Tag,
  Tile,
} from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  cancelEvent,
  completeEvent,
  confirmEvent,
  deleteEvent,
  returnEventToDraft,
  rotateEventPublicId,
  updateEvent,
} from '../../api/generated/events/events';
import { useNow } from '../../app/useNow';
import { PagePlaceholder } from '../../app/PagePlaceholder';
import { PageShell } from '../../app/PageShell';
import { ErrorState } from '../../app/PageState';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { eventAccess } from './access';
import { SectionTabs } from '../opendays/components/SectionTabs';
import { FillMeter } from './components/FillMeter';
import { InvitationBanner } from './components/InvitationBanner';
import { EventStatusTag, PublicPageTag, SignupStateTag } from './components/StatusTags';
import { ConfirmDialog } from './dialogs/ConfirmDialog';
import { EditDetailsDialog } from './dialogs/EditDetailsDialog';
import { GoLivePanel } from './dialogs/GoLivePanel';
import { MoneyTab } from './edit/MoneyTab';
import { PublicPageTab } from './edit/PublicPageTab';
import { ScheduleTab } from './edit/ScheduleTab';
import { InvitationsTab } from './edit/InvitationsTab';
import { TasksTab } from './edit/TasksTab';
import { eventMutationMessage } from './errors';
import { EventFilesPanel } from './EventFilesPanel';
import { rangeLabel } from './format';
import { INVITATION_PARAM } from './invitation';
import { isClosed, READINESS, type FixTarget } from './logic';
import { eventBody } from './requestBodies';
import { eventInvitationsQueryOptions, eventQueryOptions, eventShiftsQueryOptions, invalidateEvents } from './queries';

type Tab = 'schedule' | 'tasks' | 'invitations' | 'money' | 'properties';
type Dialog = 'edit' | 'golive' | 'rotate' | 'confirm' | 'draft' | 'complete' | 'cancel' | 'delete';
type Lifecycle = 'confirm' | 'draft' | 'complete' | 'cancel' | 'delete';

/**
 * One page for helpers and organizers. Everyone gets the schedule, where helpers join from the row; organizers who
 * manage the event also get Tasks and Properties (details, lifecycle, public page and files) instead of a separate
 * edit mode. The header carries only the key facts.
 */
export function EventPage() {
  const { eventId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const user = useCurrentUser();
  const access = eventAccess(user);
  const money = access.manage && hasPermission(user, PermissionId.working_groupsread);
  const now = useNow(30_000);
  const query = useQuery(eventQueryOptions(eventId));
  const shifts = useQuery(eventShiftsQueryOptions(eventId));
  const invitations = useQuery(eventInvitationsQueryOptions(eventId, access.manage || access.staffing));
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const lifecycle = useMutation({
    mutationFn: async (kind: Lifecycle): Promise<void> => {
      const version = { expectedVersion: query.data?.version ?? 0 };
      switch (kind) {
        case 'confirm':
          await confirmEvent(eventId, version);
          return;
        case 'draft':
          await returnEventToDraft(eventId, version);
          return;
        case 'complete':
          await completeEvent(eventId, version);
          return;
        case 'cancel':
          await cancelEvent(eventId, version);
          return;
        default:
          await deleteEvent(eventId, version);
      }
    },
    onSuccess: async (_, kind) => {
      await invalidateEvents(client);
      setDialog(null);
      if (kind === 'delete') void navigate('/events', { replace: true });
    },
  });
  const pin = useMutation({
    mutationFn: (pinned: boolean) => updateEvent(eventId, eventBody(query.data!, { pinned })),
    onSuccess: () => invalidateEvents(client),
  });
  const rotate = useMutation({
    mutationFn: () => rotateEventPublicId(eventId, { expectedVersion: query.data?.version ?? 0 }),
    onSuccess: async () => {
      await invalidateEvents(client);
      setDialog('golive');
    },
  });

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'schedule', label: 'Schedule' },
    ...(access.manage
      ? [
          {
            id: 'tasks' as const,
            label: 'Tasks',
            count: query.data ? query.data.taskTotal - query.data.taskCompleted : undefined,
          },
        ]
      : []),
    ...(access.manage || access.staffing
      ? [{ id: 'invitations' as const, label: 'Invitations', count: invitations.data?.items.length }]
      : []),
    ...(money ? [{ id: 'money' as const, label: 'Money' }] : []),
    ...(access.manage ? [{ id: 'properties' as const, label: 'Properties' }] : []),
  ];
  const requested = params.get('tab') as Tab | null;
  const tab: Tab = requested && tabs.some((item) => item.id === requested) ? requested : 'schedule';
  const linkedInvitation = params.get(INVITATION_PARAM);
  const setTab = (next: Tab) => setParams(next === 'schedule' ? {} : { tab: next }, { replace: true });

  const crumbs = [{ label: 'Events', to: '/events' }];
  if (query.isPending) return <PagePlaceholder label="Loading event" />;
  if (query.isError)
    return (
      <PageShell title="Event" breadcrumbs={crumbs} width="wide">
        <ErrorState
          title="Unable to load event"
          message="It may not exist or you may no longer have access."
          onRetry={() => void query.refetch()}
        />
      </PageShell>
    );
  const event = query.data;

  const closed = isClosed(event.status);
  const live = event.goLive.publicPage.state === 'live';
  const ended = Boolean(event.rangeEndsAt) && Date.parse(event.rangeEndsAt!) <= now;
  const close = () => {
    lifecycle.reset();
    setDialog(null);
  };
  const run = (kind: Lifecycle) => lifecycle.mutate(kind);
  const fix = (target: FixTarget) => {
    if (target === 'details') setDialog('edit');
    else if (target === 'confirm') setDialog('confirm');
    else if (target === 'programme' || target === 'public') {
      setDialog(null);
      setTab(target === 'programme' ? 'schedule' : 'properties');
    }
  };
  const failure = lifecycle.isError ? eventMutationMessage(lifecycle.error) : undefined;
  const missing = event.goLive.confirmUnmet.map((code) => READINESS[code].text);
  const deleteBlocked =
    event.status !== 'draft'
      ? 'Only a draft can be deleted. Cancel the event to close it instead.'
      : event.hasAssignmentHistory
        ? 'This event has assignment history (including cancelled signups). Cancel it instead; history is kept for the audit trail.'
        : undefined;

  const lifecycleMenu = access.manage && (
    <OverflowMenu flipped aria-label="Event actions" iconDescription="Event actions">
      {event.status === 'confirmed' && <OverflowMenuItem itemText="Back to draft" onClick={() => setDialog('draft')} />}
      {!closed && <OverflowMenuItem itemText="Cancel event" isDelete hasDivider onClick={() => setDialog('cancel')} />}
      <OverflowMenuItem itemText="Delete event" isDelete hasDivider={closed} onClick={() => setDialog('delete')} />
    </OverflowMenu>
  );
  const eventCard = (
    <Tile>
      <div className="evl-tile-head">
        <h3 className="evl-h3">Event</h3>
        <div className="ev-inline">
          {!closed && (
            <Button kind="tertiary" size="sm" renderIcon={Edit} onClick={() => setDialog('edit')}>
              Edit details
            </Button>
          )}
          {lifecycleMenu}
        </div>
      </div>
      <dl className="evl-props">
        <div>
          <dt>Name</dt>
          <dd>{event.name}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <EventStatusTag status={event.status} size="sm" />
          </dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>{rangeLabel(event)}</dd>
        </div>
        <div>
          <dt>Location</dt>
          <dd>{event.location || <span className="ev-secondary">Not set</span>}</dd>
        </div>
        <div>
          <dt>Owner</dt>
          <dd>
            {event.ownerName ?? (
              <Tag type="red" size="sm">
                No owner yet
              </Tag>
            )}
          </dd>
        </div>
        <div>
          <dt>Staffing</dt>
          <dd>
            {event.requiredCount === 0 ? (
              <span className="ev-secondary">No places</span>
            ) : (
              <FillMeter filled={event.filledCount} required={event.requiredCount} />
            )}
          </dd>
        </div>
        <div>
          <dt>Public page</dt>
          <dd className="ev-inline">
            <PublicPageTag event={event} size="sm" />
            {live && (
              <CarbonLink as={Link} to={`/events/public/${event.publicId}`} renderIcon={Launch}>
                Open
              </CarbonLink>
            )}
          </dd>
        </div>
        <div>
          <dt>Helper signup</dt>
          <dd>
            <SignupStateTag event={event} size="sm" />
          </dd>
        </div>
        {event.internalDescription && (
          <div className="evl-props__wide">
            <dt>Internal note</dt>
            <dd className="ev-pre">{event.internalDescription}</dd>
          </div>
        )}
      </dl>
      {access.manage && (
        <div className="ev-inline">
          {(!closed || live) && (
            <Button kind="secondary" size="sm" renderIcon={Rocket} onClick={() => setDialog('golive')}>
              {live ? 'Public link & signup' : 'Go live'}
            </Button>
          )}
          {event.status === 'draft' && (
            <Button size="sm" onClick={() => setDialog('confirm')}>
              Confirm event
            </Button>
          )}
          {event.status === 'confirmed' && (
            <Button size="sm" kind={ended ? 'primary' : 'tertiary'} onClick={() => setDialog('complete')}>
              Mark completed
            </Button>
          )}
          {!closed && (
            <Button
              size="sm"
              kind="ghost"
              renderIcon={event.pinned ? PinFilled : Pin}
              aria-pressed={event.pinned}
              disabled={pin.isPending}
              onClick={() => pin.mutate(!event.pinned)}
            >
              {event.pinned ? 'Unpin from dashboard' : 'Pin to dashboard'}
            </Button>
          )}
        </div>
      )}
      {pin.isError && <p className="ev-error">{eventMutationMessage(pin.error)}</p>}
      {event.pinned && event.status === 'draft' && (
        <p className="ev-secondary">Pinned events show on the dashboard once the event is confirmed.</p>
      )}
    </Tile>
  );

  return (
    <PageShell
      title={event.name}
      width="fluid"
      className="open-days-page events-page event-detail-page"
      breadcrumbs={crumbs}
      titleAdornment={<EventStatusTag status={event.status} />}
      actions={
        <div className="evl-head-facts">
          <dl aria-label="Event summary">
            <div>
              <dt>Staffing</dt>
              <dd>
                {event.requiredCount === 0 ? (
                  <span className="ev-secondary">No places</span>
                ) : (
                  <FillMeter filled={event.filledCount} required={event.requiredCount} />
                )}
              </dd>
            </div>
          </dl>
        </div>
      }
      tabs={
        tabs.length > 1 ? (
          <SectionTabs label="Event sections" sections={tabs} selected={tab} onChange={(id) => setTab(id as Tab)} />
        ) : undefined
      }
    >
      <div className="od-page">
        <InvitationBanner
          key={event.id}
          eventId={event.id}
          eventName={event.name}
          linked={linkedInvitation}
          now={now}
        />
        {event.status === 'draft' && (
          <InlineNotification
            kind="info"
            lowContrast
            hideCloseButton
            title="Draft"
            subtitle="Helpers cannot see this event or sign up yet."
          />
        )}
        {closed && live && (
          <InlineNotification
            kind="info"
            lowContrast
            hideCloseButton
            title={`This event is ${event.status}`}
            subtitle='The public page is still live; switch it off under "Public link & signup" in Properties.'
          />
        )}
        {tab === 'schedule' && (
          <ScheduleTab
            event={event}
            canSessions={access.manage}
            canShifts={access.staffing}
            canAssign={access.assign}
            canAttendees={access.staffing || access.assign}
            canSignup={access.signup}
            focusAttendance={linkedInvitation}
          />
        )}
        {tab === 'tasks' && <TasksTab event={event} now={now} canManage={access.manage} />}
        {tab === 'invitations' && <InvitationsTab event={event} />}
        {tab === 'money' && <MoneyTab event={event} />}
        {tab === 'properties' && (
          <PublicPageTab event={event} now={now} canManage={access.manage} aside={eventCard}>
            <EventFilesPanel eventId={event.id} canManage={access.manage} archived={false} />
          </PublicPageTab>
        )}
      </div>

      {dialog === 'edit' && <EditDetailsDialog event={event} onClose={close} />}
      {dialog === 'golive' && (
        <GoLivePanel
          event={event}
          shifts={shifts.data?.items ?? []}
          onClose={close}
          onFix={fix}
          onRotate={() => setDialog('rotate')}
        />
      )}
      {dialog === 'rotate' && (
        <ConfirmDialog
          heading="Rotate public link"
          label={event.name}
          confirmText="Rotate link"
          danger
          pending={rotate.isPending}
          error={rotate.isError ? eventMutationMessage(rotate.error) : undefined}
          onClose={() => setDialog('golive')}
          onConfirm={() => rotate.mutate()}
        >
          <p>
            The current public link and every QR code or flyer that uses it stop working immediately. Visitors who open
            the old link see &ldquo;not available&rdquo;. Existing signups and their management links are not affected.
          </p>
        </ConfirmDialog>
      )}
      {dialog === 'confirm' && (
        <ConfirmDialog
          heading="Confirm event"
          label={event.name}
          confirmText="Confirm event"
          pending={lifecycle.isPending}
          error={failure}
          blocked={missing.length > 0 ? `Before confirming: ${missing.join(' and ').toLowerCase()}.` : undefined}
          onClose={close}
          onConfirm={() => run('confirm')}
        >
          <p>
            A confirmed event is planned for sure and opens in-app signup for helpers: shifts still in draft open for
            signup. You can still change everything and move it back to draft.
          </p>
        </ConfirmDialog>
      )}
      {dialog === 'draft' && (
        <ConfirmDialog
          heading="Back to draft"
          label={event.name}
          confirmText="Move to draft"
          pending={lifecycle.isPending}
          error={failure}
          onClose={close}
          onConfirm={() => run('draft')}
        >
          <p>
            The event goes back to being planned and disappears for helpers. The public page keeps its state until you
            switch it off.
          </p>
        </ConfirmDialog>
      )}
      {dialog === 'complete' && (
        <ConfirmDialog
          heading="Mark as completed"
          label={event.name}
          confirmText="Mark completed"
          pending={lifecycle.isPending}
          error={failure}
          onClose={close}
          onConfirm={() => run('complete')}
        >
          <p>
            Details, programme and helpers become read-only and helper signup closes. Tasks and files stay editable for
            post-event work. The public page stays live until you switch it off.
          </p>
        </ConfirmDialog>
      )}
      {dialog === 'cancel' && (
        <ConfirmDialog
          heading="Cancel event"
          label={event.name}
          confirmText="Cancel event"
          danger
          pending={lifecycle.isPending}
          error={failure}
          onClose={close}
          onConfirm={() => run('cancel')}
        >
          <p>
            The event becomes read-only and helper signup closes. This cannot be undone. Tasks and files stay editable.
          </p>
        </ConfirmDialog>
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          heading="Delete event"
          label={event.name}
          confirmText="Delete event"
          fate="permanent"
          danger
          blocked={deleteBlocked}
          pending={lifecycle.isPending}
          error={failure}
          onClose={close}
          onConfirm={() => run('delete')}
        >
          <p>
            The event, its planning data and its files are deleted permanently. Only a draft that never had an
            assignment can be deleted.
          </p>
        </ConfirmDialog>
      )}
    </PageShell>
  );
}
