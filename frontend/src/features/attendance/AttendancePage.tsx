import { InlineNotification, Search } from '@carbon/react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import type { Visit } from '../../api/generated/models';
import { LoadingSkeleton } from '../../app/LoadingSkeleton';
import { DetailPanel } from '../../app/components/DetailPanel';
import { ListWithPanel, useListPanelLayout } from '../../app/components/ListWithPanel';
import { PanelFrame } from '../../app/components/PanelFrame';
import { formatTime } from '../../app/dateTime';
import { ErrorState } from '../../app/PageState';
import { PageShell } from '../../app/PageShell';
import { useNow } from '../../app/useNow';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { dayLabel } from '../dashboard/format';
import { toCents } from '../orders/money';
import { personBalanceOptions } from '../users/queries';
import { AttendeePanel } from './components/AttendeePanel';
import { AttendeeTable, type AttendeeGroup } from './components/AttendeeTable';
import { VoidVisitDialog } from './dialogs/VoidVisitDialog';
import { candidatesOptions, presentPeopleOptions, statisticsOptions, visitsOptions } from './queries';
import { isTeam, membershipOf, mergeTeam, useTodaysOpenDay, type Attendee } from './today';
import { useVisitActions } from './useVisitActions';
import './attendance.scss';

const attendeeOf = (visit: Visit): Attendee => ({
  personId: visit.personId,
  name: visit.displayName,
  membership: visit.membership,
  visit,
});

const byName = (a: Attendee, b: Attendee) => a.name.localeCompare(b.name);

/** Who is in the lab right now and who of the team is expected today, with one search that finds everybody else. */
export function AttendancePage() {
  const user = useCurrentUser();
  const docked = useListPanelLayout();
  const now = useNow(30_000);
  const canRead = hasPermission(user, PermissionId.attendanceread);
  const canAssist = hasPermission(user, PermissionId.attendanceassist);
  const canCorrect = hasPermission(user, PermissionId.attendancecorrect);
  const canSearchPeople = hasPermission(user, PermissionId.peoplereadall);
  const canReadBalances = canSearchPeople && hasPermission(user, PermissionId.ordersread);
  const canCountOnly = !canRead && hasPermission(user, PermissionId.attendancestatisticsread);

  const [query, setQuery] = useState('');
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [visitToVoid, setVisitToVoid] = useState<Visit | null>(null);

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const deferredQuery = useDeferredValue(query);

  const visits = useQuery(visitsOptions(canRead));
  const statistics = useQuery(statisticsOptions(canCountOnly));
  const candidates = useQuery(candidatesOptions(deferredQuery, canSearchPeople && searching));
  const { day, next, team } = useTodaysOpenDay(user, now);

  // Photos tell equal names apart; they need the right to read people.
  const present = useQuery(
    presentPeopleOptions(
      (visits.data?.items ?? []).map((visit) => visit.personId),
      canRead && canSearchPeople,
    ),
  );
  const pictures = new Map(
    (present.data?.items ?? []).map((person) => [person.id, person.profileImage?.downloadUrl] as const),
  );
  const here = (visits.data?.items ?? [])
    .map((visit) => ({ ...attendeeOf(visit), imageUrl: pictures.get(visit.personId) }))
    .sort((a, b) => (a.visit?.checkedInAt ?? '').localeCompare(b.visit?.checkedInAt ?? ''));
  const hereIds = new Set(here.map((person) => person.personId));
  const everybodyToday = mergeTeam(team, here);
  const matches = (person: Attendee) => words.every((word) => person.name.toLowerCase().includes(word));

  const balancePeople = canReadBalances ? here : [];
  const balances = useQueries({
    queries: balancePeople.map((person) => personBalanceOptions(person.personId)),
  });
  const balanceOf = (person: Attendee) =>
    balances[balancePeople.findIndex((other) => other.personId === person.personId)]?.data;

  let groups: AttendeeGroup[];
  if (searching) {
    // The server also finds people by email, phone and matriculation number.
    const foundIds = new Set((candidates.data?.items ?? []).map((person) => person.id));
    const duty = new Map(team.map((person) => [person.personId, person.duty]));
    const away = (candidates.data?.items ?? [])
      .filter((person) => !hereIds.has(person.id))
      .map((person): Attendee => ({
        personId: person.id,
        name: `${person.firstName} ${person.lastName}`,
        membership: membershipOf(person),
        imageUrl: person.profileImage?.downloadUrl,
        duty: duty.get(person.id),
      }))
      .sort(byName);
    groups = [
      { title: 'Here', rows: here.filter((person) => matches(person) || foundIds.has(person.personId)) },
      { title: 'Not here', rows: away.filter((person) => !isTeam(person)) },
      // Without the right to search people, today's team is still found.
      { title: 'Team', rows: canSearchPeople ? away.filter(isTeam) : team.filter(matches) },
    ];
  } else {
    groups = [
      { title: 'Team today', rows: everybodyToday },
      { title: 'Visitors', rows: here.filter((person) => !isTeam(person)) },
    ];
  }
  groups = groups.filter((group) => group.rows.length > 0);
  const listed = groups.flatMap((group) => group.rows);
  const selected =
    listed.find((person) => person.personId === pickedId) ??
    (docked ? (listed.find((person) => person.visit) ?? listed[0]) : undefined);

  const actions = useVisitActions({
    enabled: canRead,
    onCheckedIn: (person) => {
      setQuery('');
      setPickedId(person.personId);
    },
    onCheckedOut: (person) => setPickedId((current) => (current === person.personId ? null : current)),
  });

  const panel = selected && (
    <AttendeePanel
      key={selected.personId}
      person={selected}
      now={now}
      files={selected.visit && actions.files.data ? actions.filesOf(selected) : undefined}
      filesFailed={actions.filesFailed}
      balance={balanceOf(selected)}
      canAssist={canAssist}
      canCorrect={canCorrect}
      pending={actions.pendingId === selected.personId}
      onCheckIn={() => actions.checkIn(selected)}
      onCheckOut={() => actions.checkOut(selected)}
      onVoid={() => setVisitToVoid(selected.visit ?? null)}
      onClose={docked ? undefined : () => setPickedId(null)}
    />
  );
  const count = canRead ? visits.data?.items.length : statistics.data?.currentOccupancy;
  const loading = (canRead && visits.isPending) || (searching && canSearchPeople && candidates.isPending);
  const canFind = canRead || canSearchPeople;

  return (
    <PageShell title="Attendance" width="wide">
      <ListWithPanel
        panelLabel="Person"
        panel={
          panel ?? (
            <DetailPanel className="attendance-panel">
              <p className="attendance-quiet">Choose somebody in the list to see their details.</p>
            </DetailPanel>
          )
        }
      >
        <div className="attendance-list list-table">
          <div className="attendance-find">
            {canFind && (
              <Search
                size="lg"
                labelText="Find a person"
                placeholder={canAssist && canSearchPeople ? 'Find somebody or check them in' : 'Find somebody'}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            )}
            <p>
              {count !== undefined && (
                <span>
                  <strong>{count}</strong> checked in
                </span>
              )}
              {day && (
                <span className="attendance-quiet">
                  Open day {formatTime(day.startsAt)}–{formatTime(day.endsAt)}
                </span>
              )}
            </p>
          </div>
          {actions.filesFailed && (
            <InlineNotification
              kind="warning"
              lowContrast
              hideCloseButton
              title="Uploaded files could not be loaded"
              subtitle="Check with the person before checking them out: their files are deleted then."
            />
          )}
          {searching && candidates.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="People could not be searched"
              subtitle={candidates.error.message}
            />
          )}
          {visits.isError && !visits.data ? (
            <ErrorState
              title="Unable to load attendance"
              message="Check the connection and try again."
              onRetry={() => void visits.refetch()}
            />
          ) : listed.length > 0 ? (
            <AttendeeTable
              groups={groups}
              selectedId={selected?.personId}
              now={now}
              canAssist={canAssist}
              pendingId={actions.pendingId}
              filesOf={(person) => actions.filesOf(person).length}
              openAmountOf={(person) => {
                const total = balanceOf(person)?.total;
                return total && toCents(total) > 0 ? total : undefined;
              }}
              onSelect={(person) => setPickedId(person.personId)}
              onCheckIn={actions.checkIn}
              onCheckOut={actions.checkOut}
            />
          ) : loading ? (
            <LoadingSkeleton kind="table" label="Loading attendance" />
          ) : (
            <div className="attendance-empty">
              {searching ? (
                <>
                  <h2>No one called “{query.trim()}”</h2>
                  <p>New visitors register at the kiosk and are checked in with it.</p>
                </>
              ) : canRead ? (
                <>
                  <h2>Nobody is here</h2>
                  {next && (
                    <p>
                      The next open day is {dayLabel(next.startsAt, now)}, {formatTime(next.startsAt)}–
                      {formatTime(next.endsAt)}.
                    </p>
                  )}
                </>
              ) : (
                <p>
                  {canSearchPeople
                    ? 'Search for a name to check somebody in.'
                    : 'You can see how many people are here, not who they are.'}
                </p>
              )}
            </div>
          )}
        </div>
      </ListWithPanel>
      {!docked && (
        <PanelFrame label="Person" open={Boolean(panel)} placeholder={null} onClose={() => setPickedId(null)}>
          {panel}
        </PanelFrame>
      )}
      {actions.dialog}
      <VoidVisitDialog visit={visitToVoid} onClose={() => setVisitToVoid(null)} />
    </PageShell>
  );
}
