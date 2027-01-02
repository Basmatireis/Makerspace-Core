import { Add } from '@carbon/icons-react';
import { useMemo, useRef, useState } from 'react';
import { Button, InlineNotification, Modal, OverflowMenu, OverflowMenuItem, Search } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { WorkingGroupPurchase } from '../../api/generated/models';
import { LoadingSkeleton } from '../../app/LoadingSkeleton';
import { FilterTags } from '../../app/components/FilterTags';
import { BatchFilter, type FilterCategory, type FilterValues } from '../../app/BatchFilter';
import { DetailPanel, DetailPanelSection } from '../../app/components/DetailPanel';
import { ListWithPanel, useListPanelLayout } from '../../app/components/ListWithPanel';
import { PagePlaceholder } from '../../app/PagePlaceholder';
import { PageShell } from '../../app/PageShell';
import { EmptyState, ErrorState } from '../../app/PageState';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, mayChangeThings, PermissionId } from '../auth/permissions';
import { PageSectionTabs } from '../machinelogbook/components/machineParts';
import { formatCents, toCents } from '../orders/money';
import { BookingPanel } from './BookingPanel';
import { BudgetCard, type Figures, type MoneyFocus } from './BudgetParts';
import { CollectiveOrder } from './CollectiveOrder';
import { BookCostDialog } from './FinanceExtraDialogs';
import { FinanceRulesDialog } from './FinanceRulesDialog';
import { amountCents, countsAs, sortPeriods } from './financeModel';
import { bookingsOptions, budgetOptions, budgetPeriodsOptions, purchasesOptions } from './financeQueries';
import { projectsOptions } from './projectQueries';
import { ProjectPanel } from './ProjectPanel';
import { requestForm } from './projectModel';
import { nextPurchase } from './purchaseModel';
import { PurchasePanel } from './PurchasePanel';
import { canManageWorkingGroups, orderGroups, workingGroupsOptions } from './queries';
import { RequestDialog } from './RequestDialog';
import { SpendingList } from './SpendingList';
import { projectStep, stageOf, turnsInside, type Entry } from './spendingModel';
import { Tile } from './TaskSummary';
import { useDialogOpener } from './useDialogOpener';
import { usePurchaseActions } from './usePurchaseActions';
import '../machinelogbook/shared/shared.scss';
import './workinggroups.scss';

type Focus = MoneyFocus | 'waiting' | 'turn';
const ALL = 'all';
const TITLE = 'Projects & purchases';

/** Working groups → Projects & purchases: everything groups plan, ask for and buy, against their budget. */
export function SpendingPage() {
  const currentUser = useCurrentUser();
  const navigate = useNavigate();
  const finance = hasPermission(currentUser, PermissionId.working_group_financesmanage);
  // Management acts as the lead of every group and sees all of them like a finance manager.
  const manage = canManageWorkingGroups(currentUser);
  const everyGroup = finance || manage;
  const [params, setParams] = useSearchParams();
  const groupsQuery = useQuery(workingGroupsOptions);
  const periodsQuery = useQuery(budgetPeriodsOptions);
  const groups = useMemo(() => orderGroups(groupsQuery.data?.items ?? []), [groupsQuery.data]);
  const own = groups.filter((group) => group.isMember || group.isLead);
  const visibleGroups = everyGroup ? groups : own;
  const leadable = manage ? groups : mayChangeThings(currentUser) ? own : [];

  const requested = params.get('group');
  // A project without a working group is only found under "All groups".
  const mineQuery = useQuery({ ...projectsOptions({}), enabled: !everyGroup && own.length > 0 });
  const showAll = everyGroup || (mineQuery.data?.items ?? []).some((project) => !project.groupId);
  const scope =
    showAll && requested === ALL
      ? ALL
      : visibleGroups.some((group) => group.id === requested)
        ? (requested as string)
        : everyGroup
          ? ALL
          : (own[0]?.id ?? '');
  const groupId = scope === ALL || scope === '' ? undefined : scope;
  const selectedGroup = groups.find((group) => group.id === groupId);

  const periods = useMemo(() => sortPeriods(periodsQuery.data?.items ?? []), [periodsQuery.data]);
  const [chosenPeriod, setChosenPeriod] = useState<string | null>(null);
  const period =
    periods.find((candidate) => candidate.id === chosenPeriod) ?? periods.find((p) => p.current) ?? periods[0];
  const periodId = period?.id;

  const budgetQuery = useQuery({ ...budgetOptions({ periodId }), enabled: periodId !== undefined });
  const projectsQuery = useQuery({ ...projectsOptions({ groupId }), enabled: visibleGroups.length > 0 });
  const purchasesQuery = useQuery({ ...purchasesOptions({ groupId, periodId }), enabled: periodId !== undefined });
  const bookingsQuery = useQuery({ ...bookingsOptions({ groupId, periodId }), enabled: periodId !== undefined });

  const [focus, setFocus] = useState<Focus>(null);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<FilterValues>({});
  const setParam = (key: 'item' | 'order', value: string | null) =>
    setParams(
      (previous) => {
        const updated = new URLSearchParams(previous);
        if (value === null) updated.delete(key);
        else updated.set(key, value);
        return updated;
      },
      { replace: true },
    );
  const order = params.get('order');
  const selectedId = params.get('item');
  const setSelectedId = (id: string | null) => setParam('item', id);
  const request = useDialogOpener<{ part?: string }>();
  const rules = useDialogOpener();
  const book = useDialogOpener();
  const rowOpener = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const panelFits = useListPanelLayout();

  const projects = useMemo(() => projectsQuery.data?.items ?? [], [projectsQuery.data]);
  const purchases = useMemo(() => purchasesQuery.data?.items ?? [], [purchasesQuery.data]);
  const bookings = useMemo(() => bookingsQuery.data?.items ?? [], [bookingsQuery.data]);
  const viewer = useMemo(() => ({ personId: currentUser.person.id, finance }), [currentUser.person.id, finance]);
  const goneAfterDelete = () => {
    setSelectedId(null);
    listRef.current?.focus();
  };
  const actions = usePurchaseActions({ all: purchases, viewer, onGone: goneAfterDelete });
  const needle = search.trim().toLowerCase();

  // A project stays when it matches itself (then with all of its purchases) or when one of its purchases matches (then
  // opened, with only those).
  const { entries, forcedOpen } = useMemo(() => {
    const kind = filters.kind ?? [];
    const how = filters.how ?? [];
    const who = filters.who ?? [];
    const requestedByOne = (person?: { personId: string } | null) =>
      who.length === 0 || (person != null && who.includes(person.personId));
    const forced = new Set<string>();
    const result: Entry[] = [];
    const known = new Set(projects.map((project) => project.id));
    const found = (...texts: (string | undefined)[]) => !needle || texts.join(' ').toLowerCase().includes(needle);
    const purchaseFits = (purchase: WorkingGroupPurchase, projectFound: boolean) =>
      (projectFound || found(purchase.item, purchase.requester?.displayName, purchase.groupName)) &&
      (how.length === 0 || how.includes(purchase.how)) &&
      requestedByOne(purchase.requester) &&
      ((focus !== 'spent' && focus !== 'reserved') || countsAs(purchase) === focus) &&
      (focus !== 'waiting' || purchase.status === 'wanted') &&
      (focus !== 'turn' || nextPurchase(purchase, viewer).mine);
    const narrowed = how.length > 0 || focus !== null;
    if (kind.length === 0 || kind.includes('project')) {
      for (const project of projects) {
        const inside = purchases.filter((purchase) => purchase.projectId === project.id);
        const projectFound = found(project.title, project.requester?.displayName, project.groupName);
        const fitting = inside.filter((purchase) => purchaseFits(purchase, projectFound));
        const itself =
          projectFound &&
          requestedByOne(project.requester) &&
          (!narrowed ||
            (how.length === 0 &&
              ((focus === 'turn' && projectStep(project, viewer) !== null) ||
                (focus === 'waiting' &&
                  stageOf({ kind: 'project', id: '', project, purchases: [], total: 0 }) === 'wanted'))));
        if (inside.some((purchase) => purchase.id === selectedId)) forced.add(project.id);
        if (itself && !narrowed) {
          result.push({ kind: 'project', id: project.id, project, purchases: inside, total: inside.length });
        } else if (itself || fitting.length > 0) {
          if (fitting.length > 0) forced.add(project.id);
          result.push({ kind: 'project', id: project.id, project, purchases: fitting, total: inside.length });
        }
      }
    }
    if (kind.length === 0 || kind.includes('single')) {
      for (const purchase of purchases) {
        if (purchase.projectId && known.has(purchase.projectId)) continue;
        if (purchaseFits(purchase, false)) result.push({ kind: 'purchase', id: purchase.id, purchase });
      }
    }
    // Nobody requested a cost that was booked directly.
    const bookingsFit = how.length === 0 && who.length === 0 && (focus === null || focus === 'spent');
    if ((kind.length === 0 || kind.includes('booking')) && bookingsFit) {
      for (const booking of bookings) {
        if (found(booking.text, booking.groupName)) result.push({ kind: 'booking', id: booking.id, booking });
      }
    }
    return { entries: result, forcedOpen: forced };
  }, [projects, purchases, bookings, needle, filters, focus, viewer, selectedId]);

  const setGroup = (id: string) => {
    setFocus(null);
    setFilters({});
    setParams(
      (previous) => {
        const updated = new URLSearchParams(previous);
        updated.set('group', id);
        updated.delete('item');
        updated.delete('order');
        return updated;
      },
      { replace: true },
    );
  };

  if (groupsQuery.isPending || periodsQuery.isPending) {
    return <PagePlaceholder label="Loading projects and purchases" />;
  }
  if (groupsQuery.isError || periodsQuery.isError) {
    return (
      <PageShell title={TITLE}>
        <ErrorState title="Projects and purchases unavailable" message="Reload the page to try again." />
      </PageShell>
    );
  }
  if (visibleGroups.length === 0) {
    return (
      <PageShell title={TITLE}>
        <EmptyState title="Projects and purchases are for the members of a working group." />
      </PageShell>
    );
  }
  if (!period) {
    return (
      <PageShell title={TITLE}>
        <EmptyState
          title="No budget period yet"
          description={finance ? 'Create one on the Budget page.' : 'Management has not created one yet.'}
        />
      </PageShell>
    );
  }

  const budget = budgetQuery.data;
  const share = budget?.groups.find((entry) => entry.groupId === groupId);
  let figures: Figures | null = null;
  if (groupId === undefined && budget?.totals) {
    figures = {
      given: toCents(budget.totals.givenSum),
      spent: toCents(budget.totals.spentSum),
      reserved: toCents(budget.totals.reservedSum),
      free: toCents(budget.totals.freeSum),
      kept: toCents(budget.totals.keptBack),
    };
  } else if (share) {
    figures = {
      given: toCents(share.given),
      spent: toCents(share.spent),
      reserved: toCents(share.reserved),
      free: toCents(share.free),
    };
  }

  const turn = turnsInside(purchases, viewer).map((purchase) => nextPurchase(purchase, viewer).action);
  const steps = projects.map((project) => projectStep(project, viewer)).filter((step) => step !== null);
  const count = (...wanted: string[]) =>
    String([...turn, ...steps].filter((step) => step && wanted.includes(step)).length);
  const forms = [...purchases.map(({ form }) => form), ...projects.map(requestForm)];
  const toSign = [
    ...new Map(forms.flatMap((form) => (form?.canSign && form.waitingFor ? [[form.id, form] as const] : []))).values(),
  ];
  const waiting = purchases.filter((purchase) => purchase.status === 'wanted');
  const waitingProjects = projects.filter((project) => ['submitted', 'wiref'].includes(project.status));
  const waitingTotal =
    waiting.reduce((sum, purchase) => sum + amountCents(purchase), 0) +
    waitingProjects.reduce((sum, project) => sum + toCents(project.totals.planned), 0);
  const collective = finance && groupId === undefined;
  const ordering = collective && order !== null;
  const orderWaiting = purchases.filter(
    (purchase) => purchase.how === 'central' && purchase.status === 'approved' && !purchase.orderId,
  );

  const requestGroups = selectedGroup ? leadable.filter((group) => group.id === selectedGroup.id) : leadable;
  const canBuyFor = (groupOf: string | null | undefined, requesterId?: string) =>
    manage || (groupOf ? leadable.some((group) => group.id === groupOf) : requesterId === viewer.personId);
  const running = projects.filter(
    (project) => project.status === 'running' && canBuyFor(project.groupId, project.requester?.personId),
  );

  const requesters = new Map(
    [...projects, ...purchases].flatMap(({ requester }): [string, string][] =>
      requester && requester.personId !== currentUser.person.id ? [[requester.personId, requester.displayName]] : [],
    ),
  );
  const filterCategories: FilterCategory[] = [
    {
      key: 'kind',
      label: 'Show',
      options: [
        { id: 'project', label: 'Projects' },
        { id: 'single', label: 'Purchases without a project' },
        { id: 'booking', label: 'Booked directly' },
      ],
    },
    {
      key: 'how',
      label: 'Who pays',
      options: [
        { id: 'self', label: 'Member, money back' },
        { id: 'direct', label: 'HTU pays the invoice' },
        { id: 'central', label: 'Management orders' },
      ],
    },
    {
      key: 'who',
      label: 'Requested by',
      options: [
        { id: currentUser.person.id, label: 'You' },
        ...[...requesters].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label)),
      ],
    },
  ];

  const selectedProject = projects.find((project) => project.id === selectedId);
  const selectedPurchase = purchases.find((purchase) => purchase.id === selectedId);
  const selectedBooking = bookings.find((booking) => booking.id === selectedId);
  const close = panelFits ? () => setSelectedId(null) : undefined;
  const panel = selectedProject ? (
    <ProjectPanel key={selectedProject.id} project={selectedProject} onGone={goneAfterDelete} onClose={close} />
  ) : selectedPurchase ? (
    <PurchasePanel
      key={selectedPurchase.id}
      purchase={selectedPurchase}
      viewer={viewer}
      actions={actions}
      onClose={close}
    />
  ) : selectedBooking ? (
    <BookingPanel key={selectedBooking.id} booking={selectedBooking} finance={finance} onGone={goneAfterDelete} />
  ) : (
    <DetailPanel>
      <DetailPanelSection>
        <p className="wg-placeholder__title">Nothing selected</p>
        <p className="wg-muted">Pick a project or a purchase.</p>
      </DetailPanelSection>
    </DetailPanel>
  );
  const select = (id: string) => {
    rowOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedId(id);
  };
  const toggleFocus = (next: Focus) => {
    setParam('order', null);
    setFocus(focus === next && !ordering ? null : next);
  };

  return (
    <PageShell
      title={TITLE}
      width="wide"
      tabs={
        <PageSectionTabs
          label="Working groups"
          sections={[
            ...(showAll ? [{ id: ALL, label: 'All groups' }] : []),
            ...visibleGroups.map((group) => ({ id: group.id, label: group.name })),
          ]}
          selected={scope}
          onChange={setGroup}
        />
      }
    >
      <div className="wg-summary wg-summary--panel">
        {figures ? (
          <BudgetCard
            label="Budget"
            figures={figures}
            periods={periods}
            periodId={period.id}
            onPeriod={(id) => {
              setChosenPeriod(id);
              setSelectedId(null);
            }}
            focus={focus === 'spent' || focus === 'reserved' ? focus : null}
            onFocus={(next) => {
              setParam('order', null);
              setFocus(next);
            }}
          />
        ) : (
          <section className="wg-sbar" aria-label="Budget">
            {budgetQuery.isError ? (
              <p>The budget could not be loaded.</p>
            ) : (
              <p className="wg-muted">{budgetQuery.isPending ? 'Loading…' : 'Choose a group to see its budget.'}</p>
            )}
          </section>
        )}
        <Tile
          title="Your turn"
          count={turn.length + steps.length}
          pressed={focus === 'turn' && !ordering}
          onClick={() => toggleFocus('turn')}
          rows={
            finance
              ? [
                  ['Approve', count('approve', 'decide')],
                  ['Sign and send', count('sign', 'send')],
                  ['Hand in an invoice', count('invoice', 'fix')],
                  ['Order', count('order')],
                  ...(count('close') === '0' ? [] : [['Close a project', count('close')] as [string, string]]),
                ]
              : [
                  ['Hand in an invoice', count('invoice', 'fix')],
                  ['Change and ask again', count('again', 'project')],
                  ['Go on planning', count('plan')],
                ]
          }
        />
        {collective ? (
          <Tile
            title="Collective order"
            count={orderWaiting.length}
            pressed={ordering}
            onClick={() => setParam('order', ordering ? null : 'open')}
            rows={[
              ['Items', String(orderWaiting.length)],
              ['Total', formatCents(orderWaiting.reduce((sum, purchase) => sum + amountCents(purchase), 0))],
            ]}
          />
        ) : (
          <Tile
            title="Waiting for approval"
            count={waiting.length + waitingProjects.length}
            pressed={focus === 'waiting'}
            onClick={() => toggleFocus('waiting')}
            rows={[
              ['Projects', String(waitingProjects.length)],
              ['Purchases', String(waiting.length)],
              ['Total', formatCents(waitingTotal)],
            ]}
          />
        )}
      </div>

      {actions.error && !selectedPurchase && (
        <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={actions.error} />
      )}
      {ordering ? (
        <CollectiveOrder key={order} purchases={purchases} period={period} first={order} actions={actions} />
      ) : (
        <ListWithPanel panel={panel} panelLabel="Details">
          <div className="wg-card-list" ref={listRef} tabIndex={-1}>
            <div className="wg-toolbar">
              <FilterTags categories={filterCategories} values={filters} onChange={setFilters} />
              <div className="wg-toolbar__search">
                <Search
                  id="wg-spending-search"
                  size="lg"
                  labelText="Search projects and purchases"
                  placeholder="Search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onClear={() => setSearch('')}
                />
              </div>
              <BatchFilter
                id="wg-spending"
                label="Projects and purchases"
                categories={filterCategories}
                applied={filters}
                onApply={setFilters}
                onReset={() => setFilters({})}
              />
              <div className="wg-toolbar__actions">
                {toSign.length > 1 && (
                  <Button kind="tertiary" size="md" onClick={() => actions.forms.open(toSign, 'sign')}>
                    Sign all {toSign.length}
                  </Button>
                )}
                {finance && (
                  <OverflowMenu aria-label="Costs and rules" iconDescription="Costs and rules" flipped size="md">
                    <OverflowMenuItem itemText="Book a cost" onClick={() => book.open(true)} />
                    <OverflowMenuItem itemText="Rules and limits" onClick={() => rules.open(true)} />
                  </OverflowMenu>
                )}
                {requestGroups.length > 0 ? (
                  <Button kind="primary" size="md" renderIcon={Add} onClick={() => request.open({})}>
                    New request
                  </Button>
                ) : mayChangeThings(currentUser) ? (
                  <span className="wg-muted wg-toolbar__note">
                    Only members of a working group can ask for something.
                  </span>
                ) : null}
              </div>
            </div>
            {(purchasesQuery.data?.truncated || projectsQuery.data?.truncated) && (
              <InlineNotification
                kind="warning"
                lowContrast
                hideCloseButton
                title="Not everything is shown."
                subtitle="Narrow it down by group or period."
              />
            )}
            {(purchasesQuery.isError || projectsQuery.isError) && (
              <p className="wg-empty">The projects and purchases could not be loaded.</p>
            )}
            {purchasesQuery.isPending || projectsQuery.isPending ? (
              <LoadingSkeleton kind="table" label="Loading projects and purchases" />
            ) : (
              <SpendingList
                key={`${scope}-${focus ?? ''}-${needle}-${JSON.stringify(filters)}`}
                entries={entries}
                showGroup={groupId === undefined}
                viewer={viewer}
                actions={actions}
                selectedId={selectedId}
                forcedOpen={forcedOpen}
                onSelect={select}
                onProjectStep={(entry, step) => {
                  const form = requestForm(entry.project);
                  if (step === 'plan') void navigate(`/working-groups/projects/${entry.id}`);
                  // Two forms to sign are explained in the panel first.
                  else if (step === 'sign' && form && !entry.project.advanceRequested) {
                    actions.forms.open([form], 'sign');
                  } else select(entry.id);
                }}
                onBuy={(entry) =>
                  running.some((project) => project.id === entry.id)
                    ? () => request.open({ part: entry.id })
                    : undefined
                }
              />
            )}
          </div>
        </ListWithPanel>
      )}

      {!ordering && !panelFits && (selectedProject || selectedPurchase || selectedBooking) && (
        <Modal
          open
          passiveModal
          size="md"
          modalHeading={selectedProject ? 'Project' : 'Purchase'}
          onRequestClose={() => {
            setSelectedId(null);
            window.setTimeout(() => rowOpener.current?.focus(), 0);
          }}
        >
          {panel}
        </Modal>
      )}

      {request.value && requestGroups.length > 0 && (
        <RequestDialog
          groups={requestGroups}
          initialGroupId={selectedGroup?.id ?? ''}
          initialPart={request.value.part}
          projects={running}
          onClose={request.close}
          onProject={(created) => void navigate(`/working-groups/projects/${created.id}`)}
        />
      )}
      {book.value && (
        <BookCostDialog
          groups={selectedGroup ? [selectedGroup] : visibleGroups}
          initialGroupId={selectedGroup?.id ?? ''}
          periodId={period.id}
          onClose={book.close}
        />
      )}
      {actions.dialogs}
      {rules.value && <FinanceRulesDialog onClose={rules.close} />}
    </PageShell>
  );
}
