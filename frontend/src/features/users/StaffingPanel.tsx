import { useRef, useState } from 'react';
import {
  IconButton,
  InlineNotification,
  OverflowMenuItem,
  Search,
  Tab,
  TabList,
  TabPanel,
  TabPanels,
  Tabs,
  Tag,
} from '@carbon/react';
import { ArrowLeft, Close } from '@carbon/icons-react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type {
  Membership,
  OpenDayPeriod,
  Semester,
  StaffingEarlierSemester,
  SupervisorRow,
} from '../../api/generated/models';
import {
  assignOpenDayPerson,
  listOpenDayEligiblePeople,
  removeOpenDayAssignment,
} from '../../api/generated/open-days/open-days';
import { removeStaffingExcusal } from '../../api/generated/supervisors/supervisors';
import { ApiError } from '../../api/http-client';
import { DetailPanel } from '../../app/components/DetailPanel';
import { LoadingSkeleton } from '../../app/LoadingSkeleton';
import { formatDate, formatTime } from '../../app/dateTime';
import { useNow } from '../../app/useNow';
import { dayLabel, plural } from '../dashboard/format';
import { PanelHero } from '../machinelogbook/inventory/PanelHero';
import { AccessBlock, AccessForm, AccessTab, PanelActions } from './RoomAccessSection';
import { StaffingPortrait } from './StaffingParts';
import { daysText, labRulesGroup, labRulesLabel, membershipLabel, minimumSourceText } from './staffing';
import { staffingKeys, staffingPersonOptions, staffingScheduleOptions } from './staffingQueries';
import {
  assignmentsOf,
  assignmentsVisible,
  candidatePlaces,
  periodTakesAssignments,
  type Place,
} from './staffingPlaces';
import { focusIfLost, useFocusOnOpen } from './useRoomAccess';
import '../machinelogbook/inventory/panel.scss';

/** What the signed-in person may do from the panel. The server enforces every one of them again. */
export type PanelCan = {
  /** Assign and remove open-day assignments. */
  assign: boolean;
  /** Excuse and remove an excusal, and record room access. */
  manage: boolean;
  /** Change the membership system role. */
  membership: boolean;
  /** Open the person's profile page. */
  openPerson: boolean;
  /** Read the period's schedule. */
  schedule: boolean;
  /** Read working groups; without it the API leaves them out. */
  groups: boolean;
};

export type PanelTab = 'access' | 'days' | 'details';

const TABS: Array<{ id: PanelTab; label: string }> = [
  { id: 'access', label: 'Access' },
  { id: 'days', label: 'Open days' },
  { id: 'details', label: 'Details' },
];

type PanelProps = {
  row: SupervisorRow;
  semester: Semester | null;
  period: OpenDayPeriod | undefined;
  warningWindowDays: number;
  traineeReadyAfter: number;
  currentPersonId: string;
  can: PanelCan;
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  onClose: () => void;
  onMembership: (target: Membership) => void;
  onExcuse: () => void;
  onNotify: (message: string) => void;
};

const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Check the connection and try again.';

const timeRange = (startsAt: string, endsAt: string) => `${formatTime(startsAt)}–${formatTime(endsAt)}`;

function useRefreshAfterChange() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: staffingKeys.dashboards }),
      client.invalidateQueries({ queryKey: ['open-days'] }),
      client.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
}

/** Free places the person may take, from the period's schedule. */
function AssignPlaces({
  row,
  periodId,
  warningWindowDays,
  onBack,
  onAssigned,
}: {
  row: SupervisorRow;
  periodId: string;
  warningWindowDays: number;
  onBack: () => void;
  onAssigned: (message: string) => void;
}) {
  const now = useNow();
  const refresh = useRefreshAfterChange();
  const [query, setQuery] = useState('');
  const field = useFocusOnOpen();
  const schedule = useQuery(staffingScheduleOptions(periodId, true));
  const candidates = schedule.data ? candidatePlaces(schedule.data, row, now) : [];
  // Places that name extra roles are checked with the server's own eligibility search (bounded; it enforces again).
  const restricted = candidates.filter((place) => place.restricted).slice(0, 40);
  const checks = useQueries({
    queries: restricted.map((place) => ({
      queryKey: ['open-days', 'eligible-people', place.requirementId, row.name],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        listOpenDayEligiblePeople(place.requirementId, { search: row.name }, { signal }),
    })),
  });
  const checking = checks.some((check) => check.isPending);
  const eligible = new Set(
    restricted.filter((_place, index) => checks[index]?.data?.items.some((person) => person.personId === row.personId)),
  );
  const places = candidates.filter((place) => !place.restricted || eligible.has(place));
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const shown = places.filter((place) => {
    const text = `${dayLabel(place.startsAt, now)} ${timeRange(place.startsAt, place.endsAt)}`.toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });

  const assign = useMutation({
    mutationFn: (place: Place) =>
      assignOpenDayPerson(place.openDayId, { requirementId: place.requirementId, personId: row.personId }),
    onSuccess: async (_result, place) => {
      await refresh();
      onAssigned(`${row.name} is assigned to ${dayLabel(place.startsAt, now)}`);
    },
  });

  return (
    <div className="inv-book" role="group" aria-label="Assign to an open day">
      <div className="st-book-head">
        <IconButton label={`Back to ${row.name}`} kind="ghost" size="sm" align="right" onClick={onBack}>
          <ArrowLeft />
        </IconButton>
        <div>
          <h3>Assign to an open day</h3>
          <p className="st-secondary">Only places {row.name.split(' ')[0]} may take are listed</p>
        </div>
      </div>
      <Search
        ref={field}
        size="md"
        labelText="Search by date or weekday"
        placeholder="e.g. Tue or 12 Nov"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {assign.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Not assigned"
          subtitle={errorText(assign.error)}
        />
      )}
      {(schedule.isPending || checking) && <LoadingSkeleton kind="lines" label="Loading places" />}
      {schedule.isError && (
        <InlineNotification kind="error" lowContrast hideCloseButton title="Could not load the open days" />
      )}
      {!schedule.isPending && !checking && shown.length === 0 && (
        <p className="st-secondary">No free place this person may take.</p>
      )}
      <ul className="st-places">
        {shown.map((place) => {
          const soon =
            place.kind === 'supervisor' && new Date(place.startsAt).getTime() - now <= warningWindowDays * 86_400_000;
          return (
            <li key={place.requirementId + place.timeslotId}>
              <button
                type="button"
                className="st-place"
                disabled={assign.isPending}
                onClick={() => assign.mutate(place)}
              >
                <span>
                  <strong>
                    {dayLabel(place.startsAt, now)} · {timeRange(place.startsAt, place.endsAt)}
                  </strong>
                  <small>
                    {membershipLabel(place.kind)} place · {place.taken} of {place.required} taken
                  </small>
                </span>
                {soon ? (
                  <Tag type="red" size="sm">
                    Supervisor needed
                  </Tag>
                ) : (
                  <Tag type="blue" size="sm">
                    {plural(place.required - place.taken, 'place')} free
                  </Tag>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type Assignment = ReturnType<typeof assignmentsOf>[number];

/** The person's open days of the semester, the next ones first, then those already staffed. */
function AssignmentList({
  upcoming,
  staffed,
  now,
  removable,
  pending,
  onRemove,
}: {
  upcoming: Assignment[];
  staffed: Assignment[];
  now: number;
  removable: boolean;
  pending: boolean;
  onRemove: (item: Assignment) => void;
}) {
  if (upcoming.length + staffed.length === 0) return <p className="inv-quiet">None this semester.</p>;
  const line = (item: Assignment, state: string, canRemove: boolean) => (
    <li key={item.assignmentId}>
      <span>
        {dayLabel(item.startsAt, now)}
        <small>
          {timeRange(item.startsAt, item.endsAt)} · {membershipLabel(item.kind)}
        </small>
      </span>
      <span>
        {state}
        {canRemove && (
          <IconButton
            label={`Remove from ${dayLabel(item.startsAt, now)}`}
            kind="ghost"
            size="sm"
            align="left"
            disabled={pending}
            onClick={() => onRemove(item)}
          >
            <Close />
          </IconButton>
        )}
      </span>
    </li>
  );
  return (
    <ul className="st-lines">
      {upcoming.map((item) => line(item, 'Signed up', removable))}
      {staffed.map((item) => line(item, 'Staffed', false))}
    </ul>
  );
}

/** The open days of the shown semester and how many there were in earlier ones. */
function DaysTab({
  row,
  semester,
  traineeReadyAfter,
  earlier,
  canSchedule,
  removable,
  onNotify,
}: {
  row: SupervisorRow;
  semester: Semester | null;
  traineeReadyAfter: number;
  earlier: StaffingEarlierSemester[];
  canSchedule: boolean;
  removable: boolean;
  onNotify: (message: string) => void;
}) {
  const now = useNow();
  const refresh = useRefreshAfterChange();
  const schedule = useQuery(staffingScheduleOptions(semester?.periodId, canSchedule));
  const mine = schedule.data ? assignmentsOf(schedule.data, row.personId) : [];
  const upcoming = mine.filter((item) => new Date(item.endsAt).getTime() > now);
  const staffed = mine.filter((item) => new Date(item.endsAt).getTime() <= now).reverse();
  const remove = useMutation({
    mutationFn: (item: Assignment) => removeOpenDayAssignment(item.openDayId, item.assignmentId),
    onSuccess: async () => {
      await refresh();
      onNotify('Removed from the open day');
    },
  });
  const list = () => {
    if (!canSchedule) return null;
    if (schedule.isPending) return <LoadingSkeleton kind="lines" label="Loading open days" />;
    if (!schedule.data) return <p className="inv-quiet">The open days could not be loaded.</p>;
    if (!assignmentsVisible(schedule.data))
      return <p className="inv-quiet">Assignments are not visible with your permissions.</p>;
    return (
      <AssignmentList
        upcoming={upcoming}
        staffed={staffed}
        now={now}
        removable={removable}
        pending={remove.isPending}
        onRemove={(item) => remove.mutate(item)}
      />
    );
  };
  return (
    <>
      {row.membership === 'visitor' ? (
        <p className="inv-quiet">Visitors do not staff open days.</p>
      ) : semester === null ? (
        <p className="inv-quiet">There is no open-day period.</p>
      ) : (
        <>
          <div>
            <h3>{semester.name}</h3>
            <p className="st-secondary">
              {daysText(row)}
              {row.excused ? `: ${row.excusalReason || 'no reason given'}` : ` · ${minimumSourceText(row)}`}
              {row.membership === 'trainee' && ` · ${row.staffedAsTrainee} of ${traineeReadyAfter} as trainee`}
            </p>
          </div>
          {remove.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Not changed"
              subtitle={errorText(remove.error)}
            />
          )}
          {list()}
        </>
      )}
      {earlier.length > 0 && (
        <>
          <h3>Earlier semesters</h3>
          <ul className="st-lines">
            {earlier.map((item) => (
              <li key={item.periodId}>
                <span>{item.name}</span>
                <span>{item.excused ? 'Excused' : plural(item.staffed, 'open day')}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function DetailsTab({
  row,
  email,
  isSelf,
  showGroups,
}: {
  row: SupervisorRow;
  email: string | null | undefined;
  isSelf: boolean;
  showGroups: boolean;
}) {
  const lines = [
    { label: 'Email', value: email },
    { label: 'Last open day', value: row.lastOpenDayAt ? formatDate(row.lastOpenDayAt) : 'Never' },
    { label: 'With us since', value: formatDate(`${row.memberSince}T12:00:00Z`) },
    { label: 'Working groups', value: showGroups && (row.workingGroups.join(', ') || 'None') },
    { label: 'Lab rules', value: labRulesLabel(row) },
  ].filter((line) => line.value);
  return (
    <>
      <dl className="inv-lines st-facts">
        {lines.map((line) => (
          <div key={line.label} className="inv-line inv-line--fixed">
            <dt>{line.label}</dt>
            <dd>{line.value}</dd>
          </div>
        ))}
      </dl>
      {labRulesGroup(row) === 'not_confirmed' && (
        <p className="st-secondary">
          {isSelf ? (
            <Link to="/lab-rules/confirm">Confirm the lab rules now</Link>
          ) : (
            'They confirm the lab rules themselves in the app or at the tablet.'
          )}
        </p>
      )}
      <h3>Trainings</h3>
      {row.competencies.length > 0 ? (
        <span className="st-tags">
          {row.competencies.map((item) => (
            <Tag key={item.id} size="sm" type="cool-gray">
              {item.label}
            </Tag>
          ))}
        </span>
      ) : (
        <p className="inv-quiet">None</p>
      )}
    </>
  );
}

/**
 * The selected person, built like the panel of an inventory article: who it is, whether they have access and how far
 * they are, the actions, and everything else in tabs. A form takes the place of the actions and tabs.
 */
export function StaffingPanel({
  row,
  semester,
  period,
  warningWindowDays,
  traineeReadyAfter,
  currentPersonId,
  can,
  tab,
  onTab,
  onClose,
  onMembership,
  onExcuse,
  onNotify,
}: PanelProps) {
  const navigate = useNavigate();
  const refresh = useRefreshAfterChange();
  const [form, setForm] = useState<'assign' | 'given' | 'taken' | null>(null);
  const block = useRef<HTMLElement>(null);
  const details = useQuery(staffingPersonOptions(row.personId));
  const unexcuse = useMutation({
    mutationFn: () => removeStaffingExcusal(semester?.periodId ?? '', row.personId),
    onSuccess: async () => {
      await refresh();
      onNotify(`${row.name} is no longer excused`);
    },
  });

  const staffs = row.membership !== 'visitor';
  const assignable = can.assign && semester !== null && periodTakesAssignments(period?.status);
  const canExcuse = can.manage && semester !== null && staffs;
  const targets = (['supervisor', 'trainee', 'visitor'] as const).filter((target) => target !== row.membership);
  const closeForm = () => {
    setForm(null);
    focusIfLost(block.current);
  };

  const body = () => {
    if (form === 'assign' && semester)
      return (
        <AssignPlaces
          row={row}
          periodId={semester.periodId}
          warningWindowDays={warningWindowDays}
          onBack={closeForm}
          onAssigned={(message) => {
            onNotify(message);
            onTab('days');
            closeForm();
          }}
        />
      );
    if (form === 'given' || form === 'taken')
      return <AccessForm row={row} hasAccess={form === 'given'} onClose={closeForm} />;
    return (
      <>
        <PanelActions row={row} canRecord={can.manage} canAssign={assignable && staffs} onChoose={setForm} />
        {unexcuse.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Not changed"
            subtitle={errorText(unexcuse.error)}
          />
        )}
        {details.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Could not load the access history and earlier semesters"
          />
        )}
        <Tabs
          selectedIndex={TABS.findIndex((item) => item.id === tab)}
          onChange={({ selectedIndex }) => onTab(TABS[selectedIndex].id)}
        >
          <TabList aria-label="Person" fullWidth>
            {TABS.map((item) => (
              <Tab key={item.id}>{item.label}</Tab>
            ))}
          </TabList>
          <TabPanels>
            {TABS.map((item) => (
              <TabPanel key={item.id} className="inv-tabbed">
                {item.id === tab && item.id === 'access' && (
                  <AccessTab row={row} history={details.data?.roomAccessHistory ?? []} />
                )}
                {item.id === tab && item.id === 'days' && (
                  <DaysTab
                    row={row}
                    semester={semester}
                    traineeReadyAfter={traineeReadyAfter}
                    earlier={details.data?.earlierSemesters ?? []}
                    canSchedule={can.schedule}
                    removable={assignable}
                    onNotify={onNotify}
                  />
                )}
                {item.id === tab && item.id === 'details' && (
                  <DetailsTab
                    row={row}
                    email={details.data?.email}
                    isSelf={row.personId === currentPersonId}
                    showGroups={can.groups}
                  />
                )}
              </TabPanel>
            ))}
          </TabPanels>
        </Tabs>
      </>
    );
  };

  return (
    <DetailPanel className="inv-side st-side">
      <PanelHero
        art={<StaffingPortrait row={row} withPhoto={can.openPerson} />}
        title={row.name}
        subtitle={[membershipLabel(row.membership), ...row.extraRoles].join(' · ')}
        menuLabel={`Actions for ${row.name}`}
        onClose={onClose}
        menu={[
          can.openPerson && (
            <OverflowMenuItem
              key="open"
              itemText="Open profile"
              onClick={() => void navigate(`/people/${row.personId}`)}
            />
          ),
          ...targets.map(
            (target) =>
              can.membership && (
                <OverflowMenuItem
                  key={target}
                  itemText={`Make ${target}`}
                  isDelete={target === 'visitor'}
                  onClick={() => onMembership(target)}
                />
              ),
          ),
          canExcuse && !row.excused && (
            <OverflowMenuItem key="excuse" itemText="Excuse for this semester" onClick={onExcuse} />
          ),
          canExcuse && row.excused && (
            <OverflowMenuItem key="unexcuse" itemText="Remove excuse" onClick={() => unexcuse.mutate()} />
          ),
        ]}
      />
      <AccessBlock row={row} ref={block} />
      {body()}
    </DetailPanel>
  );
}
