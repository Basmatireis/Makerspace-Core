import '../styles.scss';
import '../../opendays/opendays.scss';
import './prototype.scss';
import { Add, RecentlyViewed, UserFavorite } from '@carbon/icons-react';
import { Button, TableToolbar, TableToolbarContent, TableToolbarSearch } from '@carbon/react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PanelFrame } from '../../../app/components/PanelFrame';
import { PageShell } from '../../../app/PageShell';
import { EmptyState } from '../../../app/PageState';
import { SectionTabs } from '../../opendays/components/SectionTabs';
import { EventPanel } from './EventPanel';
import { EventsTable } from './EventsTable';
import {
  allShifts,
  ended,
  isOrganizer,
  joinState,
  myShifts,
  openForMe,
  rangeOf,
  scopeOf,
  shortOf,
  type ShiftRef,
} from './model';
import { PrototypeBar } from './parts';
import { EventDetailsModal, ShiftEditHost } from './edit';
import { ShiftList } from './ShiftList';
import { ShiftPanel } from './ShiftPanel';
import { PrototypeProvider, usePrototype } from './store';

type Section = 'open' | 'short' | 'events';

export function EventsHomePrototype() {
  return (
    <PrototypeProvider>
      <EventsHome />
    </PrototypeProvider>
  );
}

const matches = (ref: ShiftRef, search: string) =>
  !search ||
  `${ref.event.name} ${ref.shift.name} ${ref.shift.positions.map((item) => item.name).join(' ')}`
    .toLowerCase()
    .includes(search.toLowerCase());

/**
 * PROTOTYPE `/events/prototype`: the events area built around the Open Days shift list. Helpers land on "Upcoming events",
 * where every free place they can take has its own Join button: signing up is one click from the navigation.
 */
function EventsHome() {
  const { events, persona } = usePrototype();
  const organizer = isOrganizer(persona);
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // Filters in the table toolbar instead of extra tabs: only my shifts among the upcoming ones, past events in the table.
  const [onlyMine, setOnlyMine] = useState(false);
  const [withPast, setWithPast] = useState(false);
  // Shifts joined since the tab was opened stay in "Upcoming events" until the tab changes, so rows do not jump away under
  // the pointer right after a click (and Undo stays in reach).
  const [baseline, setBaseline] = useState<ReadonlySet<string>>(
    () => new Set(myShifts(events).map((ref) => ref.shift.id)),
  );

  const open = openForMe(events, persona);
  const mine = myShifts(events).filter(({ shift }) => !ended(shift));
  const short = allShifts(events).filter(
    ({ event, shift }) => event.status === 'confirmed' && !ended(shift) && shortOf(shift) > 0,
  );
  const byScope = (scope: ReturnType<typeof scopeOf>) =>
    events
      .filter((event) => scopeOf(event) === scope)
      .sort(
        (a, b) =>
          (rangeOf(a)?.startsAt ?? '9').localeCompare(rangeOf(b)?.startsAt ?? '9') * (scope === 'past' ? -1 : 1),
      );

  // Drafts sit in the same table as planned events, organizers only, after the dated ones; the Status column tells them apart.
  const upcoming = [...byScope('upcoming'), ...(organizer ? byScope('drafts') : [])];

  const sections: { id: Section; label: string; count?: number }[] = [
    { id: 'open', label: 'Upcoming events', count: open.length },
    ...(organizer
      ? [
          { id: 'short' as const, label: 'Short-staffed', count: short.length },
          { id: 'events' as const, label: 'Events', count: upcoming.length },
        ]
      : []),
  ];
  const requested = params.get('tab') as Section | null;
  const section: Section =
    requested && sections.some((item) => item.id === requested) ? requested : organizer ? 'events' : 'open';
  const setSection = (id: string) => {
    setParams(id === (organizer ? 'events' : 'open') ? {} : { tab: id }, { replace: true });
    setSelected(null);
    setBaseline(new Set(myShifts(events).map((ref) => ref.shift.id)));
  };

  const listOf = (refs: ShiftRef[]) => refs.filter((ref) => matches(ref, search));
  const openIds = new Set(open.map((ref) => ref.shift.id));
  const stay = new Set(
    myShifts(events)
      .map((ref) => ref.shift.id)
      .filter((id) => !baseline.has(id)),
  );
  const mineOnly = section === 'open' && onlyMine;
  const shown: ShiftRef[] =
    section === 'open' && !onlyMine
      ? listOf(allShifts(events).filter((ref) => openIds.has(ref.shift.id) || stay.has(ref.shift.id)))
      : mineOnly
        ? listOf(mine)
        : section === 'short'
          ? listOf(short)
          : [];
  const selectedRef = allShifts(events).find((ref) => ref.shift.id === selected) ?? null;

  const list =
    section === 'events' ? (
      (() => {
        const rows = [...upcoming, ...(withPast ? byScope('past') : [])].filter(
          (event) => !search || event.name.toLowerCase().includes(search.toLowerCase()),
        );
        return rows.length ? (
          <EventsTable events={rows} selectedId={selectedEvent} onSelect={setSelectedEvent} />
        ) : (
          <EmptyState title="No events here" />
        );
      })()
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
        group="week"
        showEvent
        positions={
          mineOnly
            ? (_ref, position) => position.helpers.some((helper) => helper.id === 'me')
            : section === 'open'
              ? (ref, position) =>
                  stay.has(ref.shift.id) ||
                  ['joinable', 'mine'].includes(joinState(ref.event, ref.shift, position, persona).kind)
              : undefined
        }
        selectedId={selected}
        onSelect={setSelected}
      />
    );

  const isShiftSection = section === 'open' || section === 'short';
  const focusEvent = events.find((event) => event.id === selectedEvent) ?? null;
  return (
    <PageShell
      title="Events"
      width="fluid"
      className="open-days-page evp-page"
      // Helpers cannot edit events, so they only get the upcoming shifts: no table, no tabs.
      tabs={
        organizer ? (
          <SectionTabs label="Event sections" sections={sections} selected={section} onChange={setSection} />
        ) : undefined
      }
    >
      <div className="od-page">
        <PrototypeBar />
        <ShiftEditHost />
        {creating && <EventDetailsModal event={null} onClose={() => setCreating(false)} />}
        <div className="od-split">
          <div className="od-main">
            <TableToolbar aria-label="Events toolbar">
              <TableToolbarContent>
                <TableToolbarSearch
                  id="evp-search"
                  labelText="Search"
                  placeholder={isShiftSection ? 'Search by event, shift or position' : 'Search events'}
                  persistent
                  value={search}
                  onChange={(_event, value) => setSearch(value ?? '')}
                />
                {section === 'open' && (
                  <Button
                    kind="ghost"
                    size="lg"
                    renderIcon={UserFavorite}
                    className={onlyMine ? 'evp-filter is-on' : 'evp-filter'}
                    aria-pressed={onlyMine}
                    onClick={() => setOnlyMine((value) => !value)}
                  >
                    My shifts ({mine.length})
                  </Button>
                )}
                {section === 'events' && (
                  <Button
                    kind="ghost"
                    size="lg"
                    renderIcon={RecentlyViewed}
                    className={withPast ? 'evp-filter is-on' : 'evp-filter'}
                    aria-pressed={withPast}
                    onClick={() => setWithPast((value) => !value)}
                  >
                    Past events
                  </Button>
                )}
                {organizer && (
                  <Button kind="primary" size="lg" renderIcon={Add} onClick={() => setCreating(true)}>
                    Create event
                  </Button>
                )}
              </TableToolbarContent>
            </TableToolbar>
            {list}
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
              onClose={() => setSelected(null)}
              placeholder={<p>Pick a shift to see who is there. Join right from the list, no need to open it.</p>}
            >
              {selectedRef && <ShiftPanel refOf={selectedRef} onClose={() => setSelected(null)} />}
            </PanelFrame>
          )}
        </div>
      </div>
    </PageShell>
  );
}
