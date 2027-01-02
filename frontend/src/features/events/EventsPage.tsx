import './styles.scss';
import '../opendays/opendays.scss';
import './layout.scss';
import { Add, RecentlyViewed, UserFavorite } from '@carbon/icons-react';
import {
  Button,
  Link as CarbonLink,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableToolbar,
  TableToolbarContent,
  TableToolbarSearch,
} from '@carbon/react';
import { ListPagination } from '../../app/components/ListPagination';
import { StickyHeadTable } from '../../app/components/StickyHeadTable';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { dateOf, longDate } from '../opendays/model/dates';
import type { Event, EventListScope, EventStatus } from '../../api/generated/models';
import { LoadingSkeleton } from '../../app/LoadingSkeleton';
import { useUrlFilters } from '../../app/useUrlFilters';
import { appliedFilters, BatchFilter, type FilterCategory, type FilterValues } from '../../app/BatchFilter';
import { FilterTags } from '../../app/components/FilterTags';
import { periodCategory, periodOf } from '../../app/components/periodCategory';
import { COMING_PERIODS, periodInstants } from '../../app/period';
import { PanelFrame } from '../../app/components/PanelFrame';
import { PageShell } from '../../app/PageShell';
import { EmptyState, ErrorState } from '../../app/PageState';
import { SectionTabs } from '../opendays/components/SectionTabs';
import { useCurrentUser } from '../auth/auth';
import { eventAccess } from './access';
import { FillMeter } from './components/FillMeter';
import { PersonCombo } from './components/PersonCombo';
import { ScrollRegion } from './components/ScrollRegion';
import { EventStatusTag } from './components/StatusTags';
import { CreateEventDialog } from './CreateEventDialog';
import { fmtRange, rangeLabel } from './format';
import { EventPanel } from './home/EventPanel';
import { accentOf, endedAt, isMine, registrationsOf, shiftsOf, shortOf, type ShiftRef } from './home/model';
import { ShiftList } from './home/ShiftList';
import { RegistrationPanel } from './home/RegistrationPanel';
import { ShiftPanel } from './home/ShiftPanel';
import { eventListQueryOptions, upcomingParticipationQueryOptions } from './queries';
import { useDebouncedValue } from './useDebouncedValue';

type Section = 'open' | 'short' | 'events';

function OwnerFilter({
  idPrefix,
  staged,
  set,
}: {
  idPrefix: string;
  staged: FilterValues;
  set: (key: string, value: string[]) => void;
}) {
  const id = staged.owner?.[0];
  return (
    <PersonCombo
      teamOnly
      id={`${idPrefix}-owner`}
      titleText="Owner"
      value={id ? { id, displayName: staged.ownerName?.[0] ?? '' } : null}
      onChange={(choice) => {
        set('owner', choice ? [choice.id] : []);
        set('ownerName', choice ? [choice.displayName] : []);
      }}
    />
  );
}

const OWNER: FilterCategory = {
  key: 'owner',
  keys: ['owner', 'ownerName'],
  label: 'Owner',
  render: (context) => <OwnerFilter {...context} />,
  describe: (values) => values.ownerName?.[0] || 'One owner',
};
const PLANNED_FILTERS: FilterCategory[] = [
  {
    key: 'status',
    label: 'Status',
    options: [
      { id: 'draft', label: 'Draft' },
      { id: 'confirmed', label: 'Confirmed' },
    ],
  },
  { key: 'staffing', label: 'Staffing', options: [{ id: 'missing', label: 'Helpers missing' }] },
  periodCategory({ presets: COMING_PERIODS }),
  OWNER,
];
const PAST_FILTERS: FilterCategory[] = [
  {
    key: 'status',
    label: 'Status',
    options: [
      { id: 'completed', label: 'Completed' },
      { id: 'cancelled', label: 'Cancelled' },
      // Over, but nobody has completed it yet.
      { id: 'confirmed', label: 'Confirmed' },
    ],
  },
  periodCategory(),
  OWNER,
];
const FILTER_KEYS = ['status', 'staffing', 'period', 'from', 'to', 'owner', 'past'];

const matches = (ref: ShiftRef, search: string) =>
  !search ||
  `${ref.event.eventName} ${ref.shift.name} ${ref.shift.positions.map((item) => item.name).join(' ')}`
    .toLowerCase()
    .includes(search.toLowerCase());

/**
 * The events area, built around the Open Days shift list. Helpers land on "Upcoming events", where every free place
 * they can take has its own Join button: signing up is one click from the navigation. Organizers also get the
 * short-staffed shifts and the events table with a detail panel.
 */
export function EventsPage({
  createOpen = false,
  onCloseCreate,
}: { createOpen?: boolean; onCloseCreate?: () => void } = {}) {
  const access = eventAccess(useCurrentUser());
  const organizer = access.organizer;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [selectedShift, setSelectedShift] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // Filters in the table toolbar instead of extra tabs.
  const [onlyMine, setOnlyMine] = useState(false);
  const [urlFilters, setUrlFilters] = useUrlFilters(FILTER_KEYS);
  const withPast = Boolean(urlFilters.past?.length);
  // The address holds only the id of the owner; the name is what was chosen or what the list says.
  const [ownerName, setOwnerName] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const upcoming = useQuery(upcomingParticipationQueryOptions());
  const now = Date.now();
  const refs = shiftsOf(upcoming.data?.items ?? []).filter(
    (ref) => ref.shift.status !== 'cancelled' && !endedAt(ref.shift, now),
  );
  const mine = refs.filter((ref) => ref.shift.positions.some(isMine));
  const registrations = registrationsOf(upcoming.data?.items ?? [], now);
  const short = refs.filter((ref) => shortOf(ref.shift) > 0);

  const requested = params.get('tab') as Section | null;
  const sections: { id: Section; label: string; count?: number }[] = [
    {
      id: 'open',
      label: 'Upcoming events',
      count: upcoming.isSuccess ? refs.length + registrations.length : undefined,
    },
    ...(organizer
      ? [
          { id: 'short' as const, label: 'Short-staffed', count: upcoming.isSuccess ? short.length : undefined },
          { id: 'events' as const, label: 'Events' },
        ]
      : []),
  ];
  const section: Section =
    requested && sections.some((item) => item.id === requested) ? requested : organizer ? 'events' : 'open';
  const setSection = (id: string) => {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (id === (organizer ? 'events' : 'open')) next.delete('tab');
        else next.set('tab', id);
        return next;
      },
      { replace: true },
    );
    setSelectedShift(null);
    setSelectedEvent(null);
  };

  const debouncedSearch = useDebouncedValue(search.trim());
  const scope: EventListScope = withPast ? 'past' : 'planned';
  const filterCategories = withPast ? PAST_FILTERS : PLANNED_FILTERS;
  const applyFilters = (values: FilterValues, past = withPast) => {
    setUrlFilters({ ...values, past: past ? ['1'] : [] });
    setOwnerName(values.ownerName?.[0] ?? '');
    setPage(1);
  };
  const list = useQuery({
    ...eventListQueryOptions({
      scope,
      search: debouncedSearch || undefined,
      ownerPersonId: urlFilters.owner?.[0],
      status: urlFilters.status?.length ? (urlFilters.status as EventStatus[]) : undefined,
      helpersMissing: urlFilters.staffing?.length ? true : undefined,
      ...periodInstants(periodOf(urlFilters, !withPast)),
      page,
      pageSize,
    }),
    enabled: section === 'events',
    placeholderData: keepPreviousData,
  });
  const events = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const owner = urlFilters.owner?.[0];
  const ownerLabel = ownerName || events.find((event) => event.ownerPersonId === owner)?.ownerName;
  const filters: FilterValues = { ...urlFilters, ownerName: owner && ownerLabel ? [ownerLabel] : [] };

  const isShiftSection = section === 'open' || section === 'short';
  const mineOnly = section === 'open' && onlyMine;
  // Every upcoming shift is listed with all its positions; the server leaves out shifts the viewer may not see.
  const shown = (section === 'short' ? short : mineOnly ? mine : refs).filter((ref) => matches(ref, search));
  const query = search.trim().toLowerCase();
  const shownRegistrations =
    section === 'open'
      ? registrations.filter(
          (item) =>
            (!mineOnly || Boolean(item.attendance.myAttendeeId)) &&
            (!query || `${item.event.eventName} ${item.name ?? ''}`.toLowerCase().includes(query)),
        )
      : [];
  const selectedRef = refs.find((ref) => ref.shift.id === selectedShift) ?? null;
  // A registration shares the selection with the shifts: its id is the registration's.
  const selectedRegistration = registrations.find((item) => item.attendance.id === selectedShift) ?? null;
  const focusEvent = events.find((event) => event.id === selectedEvent) ?? null;

  const shiftList = upcoming.isPending ? (
    <LoadingSkeleton kind="table" label="Loading shifts" />
  ) : upcoming.isError ? (
    <ErrorState
      title="Unable to load shifts"
      message="Check the connection and try again."
      onRetry={() => void upcoming.refetch()}
    />
  ) : shown.length + shownRegistrations.length === 0 ? (
    <EmptyState
      title={mineOnly ? 'You have no shifts yet' : section === 'open' ? 'No upcoming shifts' : 'Every shift is staffed'}
      description={mineOnly ? 'Turn off the my-shifts filter to see where you can help.' : undefined}
    />
  ) : (
    <ShiftList
      refs={shown}
      registrations={shownRegistrations}
      events={upcoming.data.items}
      positions={mineOnly ? (_ref, position) => isMine(position) : undefined}
      selectedId={selectedShift}
      onSelect={setSelectedShift}
      onSelectRegistration={setSelectedShift}
    />
  );

  const table = list.isPending ? (
    <LoadingSkeleton kind="table" label="Loading events" />
  ) : list.isError ? (
    <ErrorState
      title="Unable to load events"
      message="Check the connection and try again."
      onRetry={() => void list.refetch()}
    />
  ) : events.length === 0 ? (
    <EmptyState
      title="No events here"
      description={
        debouncedSearch || appliedFilters(filterCategories, filters).length > 0
          ? 'Try different search terms or filters.'
          : withPast
            ? 'No completed or cancelled events yet.'
            : 'Create an event, add its programme and helper shifts, then put the public page live.'
      }
    />
  ) : (
    <>
      <ScrollRegion label="Events">
        <EventsTable events={events} selectedId={selectedEvent} onSelect={setSelectedEvent} />
      </ScrollRegion>
      <ListPagination
        page={page}
        pageSize={pageSize}
        totalItems={total}
        itemsPerPageText="Events per page"
        onChange={({ page: nextPage, pageSize: nextPageSize }) => {
          setPage(nextPageSize === pageSize ? nextPage : 1);
          setPageSize(nextPageSize);
        }}
      />
    </>
  );

  return (
    <PageShell
      title="Events"
      width="fluid"
      className="open-days-page events-page"
      // Helpers cannot edit events, so they only get the upcoming shifts: no table, no tabs.
      tabs={
        organizer ? (
          <SectionTabs label="Event sections" sections={sections} selected={section} onChange={setSection} />
        ) : undefined
      }
    >
      <div className="od-page">
        <div className="od-split">
          <div className="od-main list-table">
            <TableToolbar aria-label="Events toolbar">
              {section === 'events' && (
                <FilterTags categories={filterCategories} values={filters} onChange={applyFilters} />
              )}
              <TableToolbarContent>
                <TableToolbarSearch
                  id="events-search"
                  labelText="Search"
                  placeholder={
                    isShiftSection ? 'Search by event, shift or position' : 'Search by name, location or owner'
                  }
                  persistent
                  value={search}
                  onChange={(_event, value) => {
                    setSearch(value ?? '');
                    setPage(1);
                  }}
                />
                {section === 'open' && (
                  <Button
                    kind="ghost"
                    size="lg"
                    renderIcon={UserFavorite}
                    className={onlyMine ? 'evl-filter is-on' : 'evl-filter'}
                    aria-pressed={onlyMine}
                    onClick={() => setOnlyMine((value) => !value)}
                  >
                    My shifts ({mine.length})
                  </Button>
                )}
                {section === 'events' && (
                  <>
                    <BatchFilter
                      id="events"
                      label="Events"
                      categories={filterCategories}
                      applied={filters}
                      onApply={applyFilters}
                      onReset={() => applyFilters({})}
                    />
                    <Button
                      kind="ghost"
                      size="lg"
                      renderIcon={RecentlyViewed}
                      className={withPast ? 'evl-filter is-on' : 'evl-filter'}
                      aria-pressed={withPast}
                      onClick={() => {
                        // Status, staffing and period differ between the two lists; the owner stays.
                        applyFilters({ owner: filters.owner ?? [], ownerName: filters.ownerName ?? [] }, !withPast);
                        setSelectedEvent(null);
                      }}
                    >
                      Past events
                    </Button>
                  </>
                )}
                {access.manage && (
                  <Button kind="primary" size="lg" renderIcon={Add} onClick={() => setCreating(true)}>
                    Create event
                  </Button>
                )}
              </TableToolbarContent>
            </TableToolbar>
            {section === 'events' ? table : shiftList}
          </div>
          {section === 'events' && (
            <PanelFrame
              label="Event details"
              open={Boolean(focusEvent)}
              onClose={() => setSelectedEvent(null)}
              placeholder={<p>Select an event to view details</p>}
            >
              {focusEvent && <EventPanel event={focusEvent} onClose={() => setSelectedEvent(null)} />}
            </PanelFrame>
          )}
          {isShiftSection && (
            <PanelFrame
              label={selectedRegistration ? 'Registration details' : 'Shift details'}
              open={Boolean(selectedRef || selectedRegistration)}
              onClose={() => setSelectedShift(null)}
              placeholder={<p>Select a shift to view details</p>}
            >
              {selectedRegistration && (
                <RegistrationPanel
                  eventId={selectedRegistration.event.eventId}
                  title={selectedRegistration.name ?? 'Attend the event'}
                  meta={`${longDate(dateOf(selectedRegistration.startsAt))} · ${fmtRange(selectedRegistration.startsAt, selectedRegistration.endsAt)}`}
                  secondary={
                    <CarbonLink as={Link} to={`/events/${selectedRegistration.event.eventId}`}>
                      {selectedRegistration.event.eventName}
                    </CarbonLink>
                  }
                  target={{ sessionId: selectedRegistration.attendance.sessionId ?? undefined, name: '' }}
                  attendance={selectedRegistration.attendance}
                  canSignup={selectedRegistration.event.canSignup}
                  closed={false}
                  onClose={() => setSelectedShift(null)}
                />
              )}
              {selectedRef && upcoming.data && (
                <ShiftPanel
                  refOf={selectedRef}
                  events={upcoming.data.items}
                  canAssign={access.assign}
                  onClose={() => setSelectedShift(null)}
                />
              )}
            </PanelFrame>
          )}
        </div>
      </div>
      {(createOpen || creating) && (
        <CreateEventDialog
          open
          onClose={() => {
            setCreating(false);
            if (createOpen) (onCloseCreate ?? (() => void navigate('/events', { replace: true })))();
          }}
        />
      )}
    </PageShell>
  );
}

/**
 * The events table for organizers. A row click shows the event in the side panel; the event name is a real link to
 * the event page, for keyboard and screen reader users.
 */
function EventsTable({
  events,
  selectedId,
  onSelect,
}: {
  events: Event[];
  selectedId: string | null;
  onSelect: (eventId: string) => void;
}) {
  return (
    <StickyHeadTable aria-label="Events" className="evl-table evl-table--rows">
      <TableHead>
        <TableRow>
          <TableHeader>Date</TableHeader>
          <TableHeader>Event</TableHeader>
          <TableHeader>Status</TableHeader>
          <TableHeader>Staffing</TableHeader>
          <TableHeader>Tasks</TableHeader>
          <TableHeader>Owner</TableHeader>
        </TableRow>
      </TableHead>
      <TableBody>
        {events.map((event) => (
          <TableRow
            key={event.id}
            className={`evl-row-link${selectedId === event.id ? ' is-selected' : ''}`}
            aria-selected={selectedId === event.id}
            onClick={(click: React.MouseEvent) => {
              if ((click.target as HTMLElement).closest('a')) return;
              onSelect(event.id);
            }}
          >
            <TableCell>
              {rangeLabel(event)
                .split(' · ')
                .map((part, index) => (
                  <Fragment key={part}>
                    {index > 0 && ' · '}
                    <span className="evl-date">{part}</span>
                  </Fragment>
                ))}
            </TableCell>
            <TableCell>
              <div className="ev-cell-stack">
                <Link className="evl-row-link__name" to={`/events/${event.id}`}>
                  <i className="evl-dot" style={{ background: accentOf(event.id, event.color) }} aria-hidden="true" />
                  {event.name}
                </Link>
                <span className="ev-secondary">{event.location || 'No location'}</span>
              </div>
            </TableCell>
            <TableCell>
              <EventStatusTag status={event.status} size="sm" />
            </TableCell>
            <TableCell>
              {event.requiredCount === 0 ? (
                <span className="ev-secondary">No places</span>
              ) : (
                <FillMeter filled={event.filledCount} required={event.requiredCount} />
              )}
            </TableCell>
            <TableCell>
              {event.taskTotal === 0 ? (
                <span className="ev-secondary">—</span>
              ) : (
                <span className={event.tasksOverdue > 0 ? 'ev-overdue' : undefined}>
                  {event.taskCompleted}/{event.taskTotal}
                  {event.tasksOverdue > 0 && ` · ${event.tasksOverdue} overdue`}
                </span>
              )}
            </TableCell>
            <TableCell>{event.ownerName ?? <span className="ev-overdue">No owner</span>}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </StickyHeadTable>
  );
}
