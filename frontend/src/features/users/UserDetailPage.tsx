import { lazy, Suspense, useState } from 'react';
import { Button, InlineNotification, Tab, TabList, TabPanel, TabPanels, Tabs } from '@carbon/react';
import { Login, Logout } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router-dom';
import type { AccountSummary, Person } from '../../api/generated/models';
import { LoadingSkeleton } from '../../app/LoadingSkeleton';
import { PagePlaceholder } from '../../app/PagePlaceholder';
import { formatDate, formatTime } from '../../app/dateTime';
import { PageShell } from '../../app/PageShell';
import { ErrorState } from '../../app/PageState';
import { visitsOptions } from '../attendance/queries';
import { membershipOf } from '../attendance/today';
import { useVisitActions } from '../attendance/useVisitActions';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { AccountDialogs } from './detail/AccountDialogs';
import { AccountTab } from './detail/AccountTab';
import { getPersonDetailAccess } from './detail/personDetailAccess';
import { PersonOverview } from './detail/PersonOverview';
import { PersonPhoto } from './detail/PersonPhoto';
import { RoleAndConfirmationDialogs } from './detail/RoleAndConfirmationDialogs';
import { usePersonDetailActions } from './detail/usePersonDetailActions';
import { personOptions, personStatusOptions } from './queries';
import { membershipLabel } from './staffing';
import './detail/personPage.scss';

// Only people who may read notification settings open this tab, and it carries the notification tables.
const PersonNotifications = lazy(() =>
  import('./detail/PersonNotifications').then(({ PersonNotifications }) => ({ default: PersonNotifications })),
);

const PersonStatistics = lazy(() =>
  import('./detail/PersonStatistics').then(({ PersonStatistics }) => ({ default: PersonStatistics })),
);

type TabKey = 'overview' | 'statistics' | 'account' | 'notifications';

/** Links from before the page had three tabs. Everything else opens the overview. */
const formerTabs: Record<string, TabKey> = { 'account-access': 'account', 'roles-permissions': 'account' };

export function UserDetailPage() {
  const { personId = '' } = useParams();
  const personQuery = useQuery(personOptions(personId));

  if (personQuery.isPending) return <PagePlaceholder label="Loading person" />;
  if (personQuery.isError || !personQuery.data) {
    return (
      <ErrorState
        title="Unable to load person"
        message="The person may no longer exist or you may not have access."
        onRetry={() => void personQuery.refetch()}
      />
    );
  }

  return <UserDetailContent key={personQuery.data.id} person={personQuery.data} />;
}

function UserDetailContent({ person }: { person: Person }) {
  const currentUser = useCurrentUser();
  const [searchParams, setSearchParams] = useSearchParams();
  const [editingPhoto, setEditingPhoto] = useState(false);
  const account: AccountSummary | undefined = person.account ?? undefined;
  const access = getPersonDetailAccess(currentUser, person, account);
  const ctrl = usePersonDetailActions({ person, account, access });
  const status = useQuery(personStatusOptions(person.id));

  const canReadVisits = hasPermission(currentUser, PermissionId.attendanceread);
  const visits = useQuery(visitsOptions(canReadVisits));
  const visit = visits.data?.items.find((item) => item.personId === person.id);
  const actions = useVisitActions({ enabled: Boolean(visit) });
  const name = `${person.firstName} ${person.lastName}`;
  const attendee = { personId: person.id, name, visit };
  const membership = membershipOf(person);

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'overview', label: 'Overview' },
    { key: 'statistics', label: 'Statistics' },
    { key: 'account', label: 'Account & roles' },
    ...(access.canReadNotifications ? [{ key: 'notifications' as const, label: 'Notifications' }] : []),
  ];
  const requested = searchParams.get('tab') ?? '';
  const wanted = formerTabs[requested] ?? requested;
  const index = Math.max(
    0,
    tabs.findIndex((tab) => tab.key === wanted),
  );
  const selectTab = (tab: TabKey) =>
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (tab === 'overview') next.delete('tab');
      else next.set('tab', tab);
      return next;
    });

  // The team need not check in, so only visitors get the button, and whoever is checked in.
  const visitButton = hasPermission(currentUser, PermissionId.attendanceassist) &&
    canReadVisits &&
    visits.data &&
    (visit || membership === 'visitor') && (
      <Button
        kind="tertiary"
        size="md"
        renderIcon={visit ? Logout : Login}
        disabled={actions.pendingId === person.id}
        onClick={() => (visit ? actions.checkOut(attendee) : actions.checkIn(attendee))}
      >
        {visit ? 'Check out' : 'Check in'}
      </Button>
    );

  const renderTab = (tab: TabKey) => {
    if (tab === 'account') return <AccountTab person={person} account={account} access={access} ctrl={ctrl} />;
    if (tab === 'statistics')
      return (
        <Suspense fallback={<LoadingSkeleton kind="cards" label="Loading statistics" />}>
          <PersonStatistics personId={person.id} />
        </Suspense>
      );
    if (tab === 'notifications')
      return (
        <Suspense fallback={<LoadingSkeleton label="Loading notification settings" />}>
          <PersonNotifications person={person} canManage={access.canManageNotifications} />
        </Suspense>
      );
    return (
      <PersonOverview
        person={person}
        own={false}
        access={access}
        account={account}
        hasAccount={Boolean(account)}
        labRules={status.data?.laborordnungStatus}
        status={status}
        onAddPicture={() => setEditingPhoto(true)}
        onInvite={() => ctrl.setConfirmKind('invite')}
        onChangeEmail={access.canEditLoginEmail ? () => ctrl.setLoginEmailModalOpen(true) : undefined}
      />
    );
  };

  const lastVisit = status.data?.lastVisitOn;
  return (
    <Tabs selectedIndex={index} onChange={({ selectedIndex }) => selectTab(tabs[selectedIndex].key)}>
      <PageShell
        title={name}
        breadcrumbs={[{ label: 'People', to: '/people' }]}
        media={
          <PersonPhoto
            person={person}
            own={currentUser.person.id === person.id}
            access={access}
            editing={editingPhoto}
            onEditingChange={setEditingPhoto}
          />
        }
        meta={
          <>
            {membership && <span>{membershipLabel(membership)}</span>}
            <span>Member since {formatDate(person.memberSince)}</span>
            {visit ? (
              <span>Here since {formatTime(visit.checkedInAt)}</span>
            ) : (
              lastVisit && <span>Last visit {formatDate(lastVisit)}</span>
            )}
          </>
        }
        actions={visitButton || undefined}
        tabs={
          <TabList aria-label="Person detail sections">
            {tabs.map((tab) => (
              <Tab key={tab.key}>{tab.label}</Tab>
            ))}
          </TabList>
        }
      >
        {ctrl.mutationError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Change not completed"
            subtitle="The record may have changed. Reload it and try again."
          />
        )}
        <TabPanels>
          {tabs.map((tab, position) => (
            <TabPanel key={tab.key} className="person-tab">
              {position === index ? renderTab(tab.key) : null}
            </TabPanel>
          ))}
        </TabPanels>
        {actions.dialog}
        <AccountDialogs person={person} passwordIdentity={access.passwordIdentity} ctrl={ctrl} />
        <RoleAndConfirmationDialogs person={person} ctrl={ctrl} />
      </PageShell>
    </Tabs>
  );
}
