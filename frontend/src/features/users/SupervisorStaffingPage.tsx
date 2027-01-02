import { useEffect, useRef, useState } from 'react';
import { InlineNotification, Select, SelectItem, Tab, TabList, TabPanel, TabPanels, Tabs } from '@carbon/react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { Membership, OpenDayPeriod, SupervisorRow } from '../../api/generated/models';
import { useUrlFilters } from '../../app/useUrlFilters';
import { LoadingSkeleton } from '../../app/LoadingSkeleton';
import { PageShell } from '../../app/PageShell';
import { ErrorState } from '../../app/PageState';
import { useCurrentUser } from '../auth/auth';
import { hasAnyPermission, hasPermission, PermissionId } from '../auth/permissions';
import { saveBlob } from '../configtransfer/helpers';
import { useNotify } from '../../app/toasts';
import { shortDate } from '../dashboard/format';
import { ExcuseDialog, MembershipDialog, PromoteDialog } from './StaffingDialogs';
import { StaffingPanel, type PanelCan, type PanelTab } from './StaffingPanel';
import { PanelFrame } from '../../app/components/PanelFrame';
import { StaffingRulesTab } from './StaffingRulesTab';
import { StaffingTable } from './StaffingTable';
import { StaffingTodos } from './StaffingTodos';
import {
  accessState,
  dropDoneTodos,
  filterDefs,
  filterRows,
  sortRows,
  staffingCsv,
  type SortKey,
  type SortState,
  type StaffingFilterValues,
  type TodoKind,
} from './staffing';
import { staffingDashboardOptions, staffingPeriodsOptions } from './staffingQueries';
import { focusIfLost, useRoomAccess } from './useRoomAccess';
import './staffing.scss';

const TABS = [
  { id: 'people', label: 'People' },
  { id: 'rules', label: 'Rules' },
] as const;

type TabId = (typeof TABS)[number]['id'];
const FILTER_KEYS = ['todo', 'access', 'membership', 'days', 'training', 'labRules'];

function PeopleTab({ canManage, periods }: { canManage: boolean; periods: OpenDayPeriod[] }) {
  const currentUser = useCurrentUser();
  const [periodId, setPeriodId] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useUrlFilters(FILTER_KEYS);
  const [sort, setSort] = useState<SortState>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  // The person page links here with the person to assign.
  const [params] = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get('person'));
  // Stays when another person is picked, so that people can be compared.
  const [panelTab, setPanelTab] = useState<PanelTab>('access');
  const [membershipChange, setMembershipChange] = useState<{ personId: string; target: Membership } | null>(null);
  const [chosenIds, setChosenIds] = useState<string[]>([]);
  /** The people chosen when the promotion dialog was opened. */
  const [promoting, setPromoting] = useState<string[] | null>(null);
  const [excusing, setExcusing] = useState(false);
  const table = useRef<HTMLDivElement>(null);
  const notify = useNotify();
  const record = useRoomAccess();
  const query = useQuery({ ...staffingDashboardOptions(periodId), placeholderData: keepPreviousData });

  // Forget a finished to-do list for good, so that an Undo does not filter the table again.
  const people = query.data?.supervisors;
  useEffect(() => {
    if (!people) return;
    const open = dropDoneTodos(filters, people);
    if (open.todo?.length !== filters.todo?.length) setFilters(open);
  }, [people, filters, setFilters]);

  if (query.isPending) return <LoadingSkeleton kind="list-panel" label="Loading staffing" />;
  if (query.isError || !query.data) {
    return (
      <ErrorState
        title="Unable to load staffing"
        message="Check the connection and try again."
        onRetry={() => void query.refetch()}
      />
    );
  }

  const { semester, rules, supervisors } = query.data;
  const selectedPeriodId = periodId ?? semester?.periodId ?? '';
  const period = periods.find((item) => item.id === semester?.periodId);
  const defs = filterDefs(supervisors);
  const applied = dropDoneTodos(filters, supervisors);
  const visible = sortRows(filterRows(supervisors, search, applied), sort);
  // Only people the table shows can be chosen: whoever a filter hides must not change unseen.
  const chosen = visible.filter((row) => chosenIds.includes(row.personId));
  const selected = supervisors.find((row) => row.personId === selectedId) ?? null;

  const can: PanelCan = {
    assign: hasPermission(currentUser, PermissionId.open_daysassign),
    manage: canManage,
    membership: hasPermission(currentUser, PermissionId.peoplerolesassign),
    openPerson: hasPermission(currentUser, PermissionId.peoplereadall),
    groups: hasPermission(currentUser, PermissionId.working_groupsread),
    schedule: hasAnyPermission(currentUser, [PermissionId.open_daysread, PermissionId.open_daysmanage]),
  };

  const applyFilters = (values: StaffingFilterValues) => {
    setFilters(values);
    setPage(1);
  };
  const toggleSort = (key: SortKey) => {
    setSort((current) => {
      if (current?.key !== key) return { key, direction: 'asc' };
      return current.direction === 'asc' ? { key, direction: 'desc' } : null;
    });
  };
  const confirm = (title: string) => notify({ kind: 'success', title });
  const recordFor = (rows: SupervisorRow[], hasAccess: boolean) =>
    record.mutate(
      { rows, hasAccess },
      {
        onSuccess: () => {
          setChosenIds([]);
          focusIfLost(table.current);
        },
      },
    );
  const onTodo = (kind: TodoKind, row: SupervisorRow) => {
    if (kind === 'ready') setMembershipChange({ personId: row.personId, target: 'supervisor' });
    else recordFor([row], kind === 'give');
  };
  const todoShown = (kind: TodoKind) => Boolean(applied.todo?.includes(kind));
  const showTodo = (kind: TodoKind) => {
    const shown = todoShown(kind);
    setSearch('');
    setChosenIds([]);
    applyFilters(shown ? {} : { todo: [kind] });
    if (!shown) table.current?.scrollIntoView({ block: 'start' });
  };
  const changing = supervisors.find((row) => row.personId === membershipChange?.personId) ?? null;
  const closePanel = () => setSelectedId(null);

  return (
    <div className="st-people">
      <StaffingTodos
        rows={supervisors}
        can={{ give: canManage, take: canManage, ready: can.membership }}
        withPhotos={can.openPerson}
        pending={record.isPending}
        shown={todoShown}
        onAction={onTodo}
        onOpen={setSelectedId}
        onShowAll={showTodo}
      />
      {semester === null && (
        <InlineNotification
          kind="info"
          lowContrast
          hideCloseButton
          title="No open-day period"
          subtitle="Supervisors and trainees are shown without open-day counts."
        />
      )}
      <div className="st-period" ref={table} tabIndex={-1} role="group" aria-label="People and semester">
        {periods.length > 0 && (
          <Select
            id="staffing-period"
            labelText="Semester"
            inline
            value={selectedPeriodId}
            onChange={(event) => {
              setPeriodId(event.target.value);
              setPage(1);
            }}
          >
            {periods.map((item) => (
              <SelectItem key={item.id} value={item.id} text={item.name} />
            ))}
          </Select>
        )}
      </div>
      <div className="st-split">
        <div className="st-split__list">
          <StaffingTable
            rows={visible}
            filterDefs={defs}
            search={search}
            filters={applied}
            sort={sort}
            page={page}
            pageSize={pageSize}
            selectedId={selected?.personId ?? null}
            hasAnyRows={supervisors.length > 0}
            unrecorded={supervisors.filter((row) => accessState(row) === 'unknown').length}
            chosen={chosen}
            can={{ access: canManage, promote: can.membership }}
            withPhotos={can.openPerson}
            pending={record.isPending}
            onChoose={setChosenIds}
            onRecord={(hasAccess) => recordFor(chosen, hasAccess)}
            onPromote={() => setPromoting(chosen.map((row) => row.personId))}
            onSearch={(value) => {
              setSearch(value);
              setPage(1);
            }}
            onFilters={applyFilters}
            onSort={(key) => {
              toggleSort(key);
              setPage(1);
            }}
            onPage={(nextPage, nextPageSize) => {
              setPage(nextPage);
              setPageSize(nextPageSize);
            }}
            onSelect={setSelectedId}
            onExport={() =>
              saveBlob(
                new Blob([staffingCsv(visible)], { type: 'text/csv;charset=utf-8' }),
                `staffing-${(semester?.name ?? 'people').toLocaleLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}.csv`,
              )
            }
          />
          <p className="st-legend">
            <span className="st-pips" aria-hidden="true">
              <i className="is-staffed" />
            </span>
            staffed
            <span className="st-pips" aria-hidden="true">
              <i className="is-booked" />
            </span>
            signed up
            <span className="st-pips" aria-hidden="true">
              <i />
            </span>
            missing.{semester && ` Sign-up deadline ${shortDate(semester.signUpBy)}.`}
          </p>
        </div>
        <PanelFrame
          label="Person details"
          open={selected !== null}
          placeholder="Pick a person to see their access and open days."
          onClose={closePanel}
        >
          {selected && (
            <StaffingPanel
              key={selected.personId}
              row={selected}
              semester={semester}
              period={period}
              warningWindowDays={rules.warningWindowDays}
              traineeReadyAfter={rules.traineeReadyAfter}
              currentPersonId={currentUser.person.id}
              can={can}
              tab={panelTab}
              onTab={setPanelTab}
              onClose={closePanel}
              onMembership={(target) => setMembershipChange({ personId: selected.personId, target })}
              onExcuse={() => setExcusing(true)}
              onNotify={confirm}
            />
          )}
        </PanelFrame>
      </div>
      <MembershipDialog
        member={changing}
        target={membershipChange?.target ?? null}
        onClose={() => setMembershipChange(null)}
        onChanged={confirm}
      />
      {promoting && (
        <PromoteDialog
          members={supervisors.filter((row) => promoting.includes(row.personId))}
          readyAfter={rules.traineeReadyAfter}
          onClose={() => {
            setPromoting(null);
            setChosenIds([]);
            focusIfLost(table.current);
          }}
          onPromoted={confirm}
        />
      )}
      <ExcuseDialog
        member={excusing ? selected : null}
        periodId={semester?.periodId ?? null}
        periodName={semester?.name ?? ''}
        onClose={() => setExcusing(false)}
        onExcused={confirm}
      />
    </div>
  );
}

/** Staffing: who staffs open days and has room access (People), and the rules behind it (Rules). */
export function SupervisorStaffingPage() {
  const currentUser = useCurrentUser();
  const [params, setParams] = useSearchParams();
  const canManage = hasPermission(currentUser, PermissionId.open_daysmanage);
  const canReadPeriods = hasAnyPermission(currentUser, [PermissionId.open_daysread, PermissionId.open_daysmanage]);
  const periodsQuery = useQuery(staffingPeriodsOptions(canReadPeriods));
  // Drafts are for the people who plan open days; the API already leaves them out for everyone else.
  const periods = (periodsQuery.data?.items ?? []).filter((period) => canManage || period.status !== 'draft');
  const tab: TabId = params.get('tab') === 'rules' ? 'rules' : 'people';

  return (
    <PageShell
      title="Staffing"
      width="wide"
      className="supervisor-staffing-page"
      tabs={
        <Tabs
          selectedIndex={TABS.findIndex((item) => item.id === tab)}
          onChange={({ selectedIndex }) =>
            setParams(
              (previous) => {
                const next = new URLSearchParams(previous);
                if (TABS[selectedIndex].id === 'people') next.delete('tab');
                else next.set('tab', TABS[selectedIndex].id);
                return next;
              },
              { replace: true },
            )
          }
        >
          <TabList aria-label="Staffing sections">
            {TABS.map((item) => (
              <Tab key={item.id}>{item.label}</Tab>
            ))}
          </TabList>
          {/* The sections render below the header, so Carbon's panels stay empty. */}
          <TabPanels>
            {TABS.map((item) => (
              <TabPanel key={item.id} className="st-tab-panel" />
            ))}
          </TabPanels>
        </Tabs>
      }
    >
      {tab === 'people' ? (
        <PeopleTab canManage={canManage} periods={periods} />
      ) : (
        <StaffingRulesTab canEdit={canManage} />
      )}
    </PageShell>
  );
}
