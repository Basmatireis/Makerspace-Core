import '../styles.scss';
import '../../opendays/opendays.scss';
import './prototype.scss';
import { Add } from '@carbon/icons-react';
import { Button, TableToolbar, TableToolbarContent, TableToolbarSearch } from '@carbon/react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PanelFrame } from '../../../app/components/PanelFrame';
import { PageShell } from '../../../app/PageShell';
import { EmptyState } from '../../../app/PageState';
import { GlanceTiles } from '../../opendays/components/GlanceTiles';
import type { GlanceTile } from '../../opendays/components/glance';
import { SectionTabs } from '../../opendays/components/SectionTabs';
import { dateOf, relativeDay, shortDate } from '../../opendays/model/dates';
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
import { JoinButton, PrototypeBar, shiftTime } from './parts';
import { ShiftList } from './ShiftList';
import { ShiftPanel } from './ShiftPanel';
import { PrototypeProvider, usePrototype } from './store';

type Section = 'open' | 'mine' | 'short' | 'events' | 'drafts' | 'past';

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
 * PROTOTYPE `/events/prototype`: the events area built around the Open Days shift list. Helpers land on "Open for me",
 * where every free place they can take has its own Join button: signing up is one click from the navigation.
 */
function EventsHome() {
  const { events, persona } = usePrototype();
  const organizer = isOrganizer(persona);
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  // Shifts joined since the tab was opened stay in "Open for me" until the tab changes, so rows do not jump away under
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

  const sections: { id: Section; label: string; count?: number }[] = [
    { id: 'open', label: 'Open for me', count: open.length },
    { id: 'mine', label: 'My shifts', count: mine.length },
    ...(organizer ? [{ id: 'short' as const, label: 'Short-staffed', count: short.length }] : []),
    { id: 'events', label: 'Events', count: byScope('upcoming').length },
    ...(organizer ? [{ id: 'drafts' as const, label: 'Drafts', count: byScope('drafts').length }] : []),
    { id: 'past', label: 'Past' },
  ];
  const requested = params.get('tab') as Section | null;
  const section: Section =
    requested && sections.some((item) => item.id === requested) ? requested : organizer ? 'events' : 'open';
  const setSection = (id: string) => {
    setParams(id === (organizer ? 'events' : 'open') ? {} : { tab: id }, { replace: true });
    setSelected(null);
    setBaseline(new Set(myShifts(events).map((ref) => ref.shift.id)));
  };

  const next = mine[0];
  const today = dateOf(new Date());
  const tiles: GlanceTile[] = [
    {
      id: 'next',
      label: 'Your next shift',
      value: next ? next.shift.name : 'None planned',
      helper: next
        ? `${next.event.name} · ${relativeDay(dateOf(next.shift.startsAt), today) || shortDate(dateOf(next.shift.startsAt))}, ${shiftTime(next.shift)}`
        : 'Pick a shift with a free place',
      section: next ? 'mine' : 'open',
    },
    {
      id: 'open',
      label: 'Places for you',
      value: open.length,
      unit: open.length === 1 ? 'shift' : 'shifts',
      helper: `In ${new Set(open.map((ref) => ref.event.id)).size} events`,
      tone: open.length ? 'bad' : 'good',
      section: 'open',
    },
    organizer
      ? {
          id: 'short',
          label: 'Short-staffed',
          value: short.length,
          unit: 'shifts',
          helper: `${short.reduce((sum, ref) => sum + shortOf(ref.shift), 0)} places still open`,
          tone: short.length ? 'warn' : 'good',
          section: 'short',
        }
      : {
          id: 'quick',
          label: 'Soonest free place',
          value: open[0] ? open[0].shift.name : '—',
          helper: open[0] ? <QuickJoin refOf={open[0]} /> : 'Nothing open right now',
        },
  ];

  const listOf = (refs: ShiftRef[]) => refs.filter((ref) => matches(ref, search));
  const openIds = new Set(open.map((ref) => ref.shift.id));
  const stay = new Set(
    myShifts(events)
      .map((ref) => ref.shift.id)
      .filter((id) => !baseline.has(id)),
  );
  const shown: ShiftRef[] =
    section === 'open'
      ? listOf(allShifts(events).filter((ref) => openIds.has(ref.shift.id) || stay.has(ref.shift.id)))
      : section === 'mine'
        ? listOf(mine)
        : section === 'short'
          ? listOf(short)
          : [];
  const selectedRef = allShifts(events).find((ref) => ref.shift.id === selected) ?? null;

  const list =
    section === 'events' || section === 'drafts' || section === 'past' ? (
      (() => {
        const rows = byScope(section === 'events' ? 'upcoming' : section).filter(
          (event) => !search || event.name.toLowerCase().includes(search.toLowerCase()),
        );
        return rows.length ? <EventsTable events={rows} /> : <EmptyState title="No events here" />;
      })()
    ) : shown.length === 0 ? (
      <EmptyState
        title={
          section === 'open'
            ? 'No free places for you'
            : section === 'mine'
              ? 'You have no shifts yet'
              : 'Every shift is staffed'
        }
        description={section === 'mine' ? 'Pick one under Open for me.' : undefined}
      />
    ) : (
      <ShiftList
        refs={shown}
        group="week"
        showEvent
        positions={
          section === 'open'
            ? (ref, position) =>
                stay.has(ref.shift.id) ||
                ['joinable', 'mine'].includes(joinState(ref.event, ref.shift, position, persona).kind)
            : section === 'mine'
              ? (_ref, position) => position.helpers.some((helper) => helper.id === 'me')
              : undefined
        }
        selectedId={selected}
        onSelect={setSelected}
      />
    );

  const isShiftSection = section === 'open' || section === 'mine' || section === 'short';
  return (
    <PageShell
      title="Events"
      width="fluid"
      className="open-days-page evp-page"
      actions={
        organizer ? (
          <Button renderIcon={Add} disabled title="Not part of the prototype">
            Create event
          </Button>
        ) : undefined
      }
      tabs={<SectionTabs label="Event sections" sections={sections} selected={section} onChange={setSection} />}
    >
      <div className="od-page">
        <PrototypeBar />
        <GlanceTiles tiles={tiles} onSection={setSection} />
        <div className={isShiftSection ? 'od-split' : undefined}>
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
              </TableToolbarContent>
            </TableToolbar>
            {list}
          </div>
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

function QuickJoin({ refOf }: { refOf: ShiftRef }) {
  const { persona } = usePrototype();
  const position = refOf.shift.positions.find(
    (item) => joinState(refOf.event, refOf.shift, item, persona).kind === 'joinable',
  );
  return (
    <span className="evp-quick">
      <span>
        {refOf.event.name} · {shortDate(dateOf(refOf.shift.startsAt))}, {shiftTime(refOf.shift)}
      </span>
      {position && (
        <JoinButton
          event={refOf.event}
          shift={refOf.shift}
          position={position}
          label={`Join as ${position.name}`}
          kind="primary"
        />
      )}
    </span>
  );
}
