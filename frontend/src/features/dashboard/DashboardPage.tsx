import { useQuery } from '@tanstack/react-query';
import { Suspense, lazy, useState } from 'react';
import { PageShell } from '../../app/PageShell';
import { RoomAccessNotice } from '../../app/RoomAccessNotice';
import { LoadingSkeleton } from '../../app/LoadingSkeleton';
import { ErrorState } from '../../app/PageState';
import { useNow } from '../../app/useNow';
import { useCurrentUser } from '../auth/auth';
import { useBranding } from '../branding/branding';
import { canAccessOpenDays, hasAnyPermission, hasPermission, PermissionId } from '../auth/permissions';
import { BalanceTile } from './BalanceTile';
import { ComingUpPanel } from './ComingUpPanel';
import { NextOpenDayTile, UpcomingOpenDaysList } from './GuestOpenDays';
import { LabRulesNotice, LabRulesTile } from './LabRules';
import PinboardSkeleton from '../workinggroups/PinboardSkeleton';
import { NextUpTile } from './NextUpTile';
import { NoAccessTile } from './NoAccessTile';
import { SemesterTile } from './SemesterTile';
import { PayDialog } from './PayDialog';
import { jobItems, orderItems } from './balance';
import { pickGreeting, replayRandom, upcomingOpenDays } from './format';
import { ownLabRulesOptions, ownRoomAccessOptions, personalDashboardOptions, publicOpenDaysOptions } from './queries';
import './dashboard.scss';
import './panel.scss';

// The working-groups part is its own chunk: the first paint of the dashboard does not wait for it.
const DashboardPinboard = lazy(() => import('../workinggroups/DashboardPinboard'));
const EventOffers = lazy(() => import('./EventOffers'));

/** Free event places shown to people who do not staff open days: the same 14 days as the open-day warning. */
const EVENT_OFFER_DAYS = 14;

/**
 * The landing page: the pinboard, beside it what is next, the semester and the open balance. People without a staffing level see their lab
 * rules status and the next open days in place of Next up. Statistics are in the own profile. Somebody of the team who is
 * recorded as having no room access sees only that, how to get it back, and the open balance.
 */
export function DashboardPage() {
  const currentUser = useCurrentUser();
  const now = useNow();
  const { funGreetings, funGreetingShare } = useBranding().identity;
  // Drawn once per visit so the title does not change on every render (the clock ticks).
  const [rolls] = useState(() => [Math.random(), Math.random()]);
  const dashboard = useQuery(personalDashboardOptions);
  const labRules = useQuery(ownLabRulesOptions);
  /** Ids ticked in the pay dialog; null while it is closed. */
  const [paying, setPaying] = useState<string[] | null>(null);
  const staffed = dashboard.data?.staffing !== undefined;
  const publicDays = useQuery({ ...publicOpenDaysOptions, enabled: dashboard.isSuccess && !staffed });

  const withoutAccess = staffed && currentUser.roomAccessWithdrawn === true;
  const roomAccess = useQuery({ ...ownRoomAccessOptions(currentUser.person.id), enabled: withoutAccess });

  if (dashboard.isPending || dashboard.isError || (withoutAccess && roomAccess.isPending)) {
    return (
      <PageShell title="Dashboard" width="wide">
        {!dashboard.isError ? (
          <LoadingSkeleton kind="dashboard" label="Loading your dashboard" />
        ) : (
          <ErrorState
            title="Unable to load your dashboard"
            message="Check the connection and try again."
            onRetry={() => void dashboard.refetch()}
          />
        )}
      </PageShell>
    );
  }

  const data = dashboard.data;
  const canFindOpenDays = canAccessOpenDays(currentUser);
  const canSignUp = hasPermission(currentUser, PermissionId.open_dayssignup);
  const canLeave = { openDays: canSignUp, events: hasPermission(currentUser, PermissionId.eventssignup) };
  const canReadPinboard = hasPermission(currentUser, PermissionId.working_groupsread);
  const comingUp = (data.comingUp ?? []).filter((item) => new Date(item.endsAt).getTime() > now);
  const labRulesStatus = labRules.data;
  const upcoming = upcomingOpenDays(publicDays.data?.items ?? [], now);
  const balance = data.balance;
  const canPay =
    hasPermission(currentUser, PermissionId.ordersread) &&
    hasPermission(currentUser, PermissionId.paymentsread) &&
    hasPermission(currentUser, PermissionId.paymentsrecord);
  const canPayJobs =
    canPay &&
    hasPermission(currentUser, PermissionId.orderswrite) &&
    hasPermission(currentUser, PermissionId.ordersfinalize);
  const payItems = balance ? [...orderItems(balance), ...(canPayJobs ? jobItems(balance) : [])] : [];
  const canOpenEvents = hasAnyPermission(currentUser, [
    'events.read',
    'events.manage',
    'events.staffing.manage',
    'events.assign',
  ]);

  const balanceTile = balance && (
    <BalanceTile
      balance={balance}
      canPay={canPay}
      canPayJobs={canPayJobs}
      hasPayable={payItems.length > 0}
      onPay={() => setPaying(payItems.map((item) => item.id))}
      hint={withoutAccess ? 'You can pay on any open day, a supervisor takes the payment.' : undefined}
    />
  );

  const title = pickGreeting({
    now,
    firstName: data.person.firstName,
    funGreetings,
    funGreetingShare,
    random: replayRandom(rolls),
  });

  if (data.staffing && withoutAccess) {
    return (
      <PageShell title={title} width="wide">
        <div className="db-no-access">
          <NoAccessTile
            staffing={data.staffing}
            access={roomAccess.data?.staffing?.roomAccess}
            canFindOpenDays={canFindOpenDays}
          />
          {balanceTile}
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell title={title} width="wide">
      {currentUser.roomAccessWithdrawn && <RoomAccessNotice />}
      {data.staffing && labRulesStatus && (
        <div className="db-notices">
          <LabRulesNotice status={labRulesStatus} />
        </div>
      )}
      <div className={data.staffing && canReadPinboard ? 'db-grid db-grid--split' : 'db-grid'}>
        {data.staffing ? (
          <div className="db-side">
            <div className="db-side__tiles">
              <NextUpTile
                items={comingUp}
                staffing={data.staffing}
                now={now}
                canSignUp={canSignUp}
                canLeave={canLeave}
                canFindOpenDays={canFindOpenDays}
                canOpenEvents={canOpenEvents}
                eventOffers={
                  canOpenEvents && (
                    <Suspense fallback={null}>
                      <EventOffers now={now} days={data.staffing.warningWindowDays} />
                    </Suspense>
                  )
                }
              />
              <SemesterTile staffing={data.staffing} canFindOpenDays={canFindOpenDays} />
              {balanceTile}
            </div>
          </div>
        ) : (
          <div className="db-guest">
            {canOpenEvents && (
              <Suspense fallback={null}>
                <EventOffers now={now} days={EVENT_OFFER_DAYS} tile />
              </Suspense>
            )}
            {labRulesStatus && <LabRulesTile status={labRulesStatus} />}
            <NextOpenDayTile next={upcoming[0]} now={now} />
            {balanceTile}
            <UpcomingOpenDaysList days={upcoming} now={now} />
            {comingUp.length > 0 && (
              <ComingUpPanel items={comingUp} now={now} canLeave={canLeave} canFindOpenDays={false} />
            )}
          </div>
        )}
        {canReadPinboard && (
          <Suspense fallback={<PinboardSkeleton />}>
            <DashboardPinboard />
          </Suspense>
        )}
      </div>
      {balance && paying !== null && (
        <PayDialog balance={balance} initialSelected={paying} canPayJobs={canPayJobs} onClose={() => setPaying(null)} />
      )}
    </PageShell>
  );
}
