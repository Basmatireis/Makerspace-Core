import './styles.scss';
import '../opendays/opendays.scss';
import './layout.scss';
import { Add, RecentlyViewed, UserFavorite } from '@carbon/icons-react';
import {
  Button,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableToolbar,
  TableToolbarContent,
  TableToolbarSearch,
} from '@carbon/react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { Event, EventListScope } from '../../api/generated/models';
import { BatchFilter, type FilterValues } from '../../app/BatchFilter';
import { PanelFrame } from '../../app/components/PanelFrame';
import { PageShell } from '../../app/PageShell';
import { EmptyState, ErrorState, InlineLoadingState } from '../../app/PageState';
import { SectionTabs } from '../opendays/components/SectionTabs';
import { useCurrentUser } from '../auth/auth';
import { eventAccess } from './access';
import { FillMeter } from './components/FillMeter';
import { PersonCombo } from './components/PersonCombo';
import { ScrollRegion } from './components/ScrollRegion';
import { EventStatusTag } from './components/StatusTags';
import { CreateEventDialog } from './CreateEventDialog';
import { rangeLabel } from './format';
import { EventPanel } from './home/EventPanel';
import { accentOf, endedAt, isMine, shiftsOf, shortOf, type ShiftRef } from './home/model';
import { ShiftList } from './home/ShiftList';
import { ShiftPanel } from './home/ShiftPanel';
import { eventListQueryOptions, upcomingParticipationQueryOptions } from './queries';
import { useDebouncedValue } from './useDebouncedValue';

type Section = 'open' | 'short' | 'events';
const PAGE_SIZES = [10, 25, 50];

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
      id={`${idPrefix}-owner`}
      titleText="Owner"
      value={id ? { id, label: staged.ownerName?.[0] ?? '' } : null}
      onChange={(choice) => {
        set('owner', choice ? [choice.id] : []);
        set('ownerName', choice ? [choice.label] : []);
      }}
    />
  );
}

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
  const [withPast, setWithPast] = useState(false);
  const [owner, setOwner] = useState<FilterValues>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  // Shifts joined since the tab was opened stay in "Upcoming events" until the tab changes, so rows do not jump away
  // under the pointer right after a click (and Undo stays in reach).
  const [stay, setStay] = useState<ReadonlySet<string>>(new Set());

  const upcoming = useQuery(upcomingParticipationQueryOptions());
  const now = Date.now();
  const refs = shiftsOf(upcoming.data?.items ?? []).filter(
    (ref) => ref.shift.status !== 'cancelled' && !endedAt(ref.shift, now),
  );
  const open = refs.filter((ref) => ref.shift.positions.some((item) => item.joinable));
  const mine = refs.filter((ref) => ref.shift.positions.some(isMine));
  const short = refs.filter((ref) => shortOf(ref.shift) > 0);

  const requested = params.get('tab') as Section | null;
  const sections: { id: Section; label: string; count?: number }[] = [
    { id: 'open', label: 'Upcoming events', count: upcoming.isSuccess ? open.length : undefined },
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
    setParams(id === (organizer ? 'events' : 'open') ? {} : { tab: id }, { replace: true });
    setSelectedShift(null);
    setSelectedEvent(null);
    setStay(new Set());
  };

  const debouncedSearch = useDebouncedValue(search.trim());
  const scope: EventListScope = withPast ? 'past' : 'planned';
  const list = useQuery({
    ...eventListQueryOptions({
      scope,
      search: debouncedSearch || undefined,
      ownerPersonId: owner.owner?.[0],
      page,
      pageSize,
    }),
    enabled: section === 'events',
    placeholderData: keepPreviousData,
  });
  const events = list.data?.items ?? [];
  const total = list.data?.total ?? 0;

  const isShiftSection = section === 'open' || section === 'short';
  const mineOnly = section === 'open' && onlyMine;
  const openIds = new Set(open.map((ref) => ref.shift.id));
  const shown = (
    section === 'short'
      ? short
      : mineOnly
        ? mine
        : refs.filter((ref) => openIds.has(ref.shift.id) || stay.has(ref.shift.id))
  ).filter((ref) => matches(ref, search));
  const remember = (shiftId: string) => setStay((current) => new Set(current).add(shiftId));
  const selectedRef = refs.find((ref) => ref.shift.id === selectedShift) ?? null;
  const focusEvent = events.find((event) => event.id === selectedEvent) ?? null;

  const shiftList = upcoming.isPending ? (
    <InlineLoadingState label="Loading shifts" />
  ) : upcoming.isError ? (
    <ErrorState
      title="Unable to load shifts"
      message="Check the connection and try again."
      onRetry={() => void upcoming.refetch()}
    />
  ) : shown.length === 0 ? (
    <EmptyState
      title={
        mineOnly ? 'You have no shifts yet' : section === 'open' ? 'No free places for you' : 'Every shift is staffed'
      }
      description={mineOnly ? 'Turn off the my-shifts filter to see where you can help.' : undefined}
    />
  ) : (
    <ShiftList
      refs={shown}
      events={upcoming.data.items}
      positions={
        mineOnly
          ? (_ref, position) => isMine(position)
          : section === 'open'
            ? (ref, position) => stay.has(ref.shift.id) || position.joinable || isMine(position)
            : undefined
      }
      selectedId={selectedShift}
      onSelect={setSelectedShift}
      onJoined={remember}
    />
  );

  const table = list.isPending ? (
    <InlineLoadingState label="Loading events" />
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
        debouncedSearch || owner.owner?.length
          ? 'Try another search or owner.'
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
      <Pagination
        page={page}
        pageSize={pageSize}
        pageSizes={PAGE_SIZES}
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
          <div className="od-main">
            <TableToolbar aria-label="Events toolbar">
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
                    <Button
                      kind="ghost"
                      size="lg"
                      renderIcon={RecentlyViewed}
                      className={withPast ? 'evl-filter is-on' : 'evl-filter'}
                      aria-pressed={withPast}
                      onClick={() => {
                        setWithPast((value) => !value);
                        setPage(1);
                        setSelectedEvent(null);
                      }}
                    >
                      Past events
                    </Button>
                    <BatchFilter
                      id="events"
                      label="Events"
                      categories={[
                        {
                          key: 'owner',
                          keys: ['owner', 'ownerName'],
                          label: 'Owner',
                          render: (context) => <OwnerFilter {...context} />,
                        },
                      ]}
                      applied={owner}
                      onApply={(values) => {
                        setOwner(values);
                        setPage(1);
                      }}
                      onReset={() => {
                        setOwner({});
                        setPage(1);
                      }}
                    />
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
              placeholder={<p>Pick an event to see its staffing, registrations and open tasks.</p>}
            >
              {focusEvent && <EventPanel event={focusEvent} onClose={() => setSelectedEvent(null)} />}
            </PanelFrame>
          )}
          {isShiftSection && (
            <PanelFrame
              label="Shift details"
              open={Boolean(selectedRef)}
              onClose={() => setSelectedShift(null)}
              placeholder={<p>Pick a shift to see who is there. Join right from the list, no need to open it.</p>}
            >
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
    <Table aria-label="Events" className="evl-table evl-table--rows">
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
            <TableCell>{rangeLabel(event)}</TableCell>
            <TableCell>
              <div className="ev-cell-stack">
                <Link className="evl-row-link__name" to={`/events/${event.id}`}>
                  <i className="evl-dot" style={{ background: accentOf(event.id) }} aria-hidden="true" />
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
    </Table>
  );
}
