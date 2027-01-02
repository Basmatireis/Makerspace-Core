/* eslint-disable react-refresh/only-export-components -- small shared parts and helpers of the pages */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Dropdown, IconButton, Popover, PopoverContent, Tag, TextInput } from '@carbon/react';
import { ArrowDown, ArrowUp, Calendar, Checkmark, ChevronDown, ChevronLeft, ChevronRight } from '@carbon/icons-react';
import { BatchFilter } from '../../app/BatchFilter';
import { addDays, dayMonthLabel, daysBetween } from './period';
import { change, comparable, COMPARES, dimension, FILTERS, periodsOn, type Measure } from './compute';
import { NO_GROUP } from './data';
import { PngButton } from './PngButton';
import { MAX_DAYS } from './queries';
import { semestersBack, useStats } from './store';
import { useMode, useSay } from './report/mode';

export function Change({
  by,
  now,
  then,
  suffix = true,
}: {
  by: Measure;
  now: number;
  then: number | null;
  suffix?: boolean;
}) {
  const { compare, then: before } = useStats();
  const say = useSay();
  const paper = useMode();
  const result = change(by, now, comparable(by, before) ? then : null);
  if (!result && paper && then === null) return null;
  if (!result) return <span className="st-change">{say('No comparison')}</span>;
  const Icon = result.difference > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={`st-change st-change--${result.tone}`}>
      {result.tone !== 'flat' && <Icon size={16} aria-hidden="true" />}
      {say(result.text)}
      {suffix && <span> {compare === 'year' ? 'vs. a year earlier' : 'vs. before'}</span>}
    </span>
  );
}
export const compareName = (compare: string) => (compare === 'year' ? 'A year earlier' : 'The period before');

export function Pick<T extends { id: string; label: string }>({
  id,
  label,
  items,
  value,
  onChange,
  className,
  up,
}: {
  id: string;
  label: string;
  items: T[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
  up?: boolean;
}) {
  return (
    <Dropdown
      id={id}
      className={className}
      titleText={label}
      label={label}
      size="md"
      direction={up ? 'top' : 'bottom'}
      items={items}
      itemToString={(item) => item?.label ?? ''}
      selectedItem={items.find((item) => item.id === value) ?? items[0]}
      onChange={({ selectedItem }) => selectedItem && onChange(selectedItem.id)}
    />
  );
}

/** Period and comparison in one button, with steps to the period before and after it. Filters are the app's own menu. */
export function Controls() {
  const { data, period, range, compare, filter, periodName, set, then } = useStats();
  const { today, firstDay } = data;
  const [open, setOpen] = useState(false);
  const length = daysBetween(range.from, range.to);
  const semesters = useMemo(() => semestersBack(today, firstDay), [today, firstDay]);
  // A semester steps to the semester before it, own dates by their own length.
  const at = semesters.findIndex((item) => item.range.from === range.from && item.range.to === range.to);
  const move = (by: number) => {
    if (at >= 0) {
      const next = semesters[at + by];
      if (next) set({ period: next.id, range: next.range });
      return;
    }
    const from = addDays(range.from, by * length);
    const to = addDays(range.to, by * length);
    if (from >= firstDay && to <= today) set({ period: 'custom', range: { from, to } });
  };
  const can = (by: number) =>
    at >= 0
      ? Boolean(semesters[at + by])
      : addDays(range.from, by * length) >= firstDay && addDays(range.to, by * length) <= today;
  const options = {
    process: [...new Map(data.machines.map((item) => [item.process, item.processName]))].map(([id, label]) => ({
      id,
      label,
    })),
    machine: data.machines.map((item) => ({ id: item.id, label: item.name })),
    material: data.types.map((item) => ({ id: item.id, label: item.name })),
    group: data.groups.map((name) => ({ id: name, label: name })),
  };
  const row = (id: string, label: string, on: boolean, pick: () => void) => (
    <li key={id}>
      <button type="button" aria-pressed={on} onClick={pick}>
        {label}
        {on && <Checkmark size={16} aria-hidden="true" />}
      </button>
    </li>
  );
  return (
    <div className="st-controls">
      <div className="st-period">
        <IconButton
          kind="ghost"
          size="sm"
          align="bottom"
          wrapperClasses="st-step"
          label="Earlier"
          disabled={!can(-1)}
          onClick={() => move(-1)}
        >
          <ChevronLeft />
        </IconButton>
        <Popover
          open={open}
          align="bottom-end"
          isTabTip={false}
          caret={false}
          dropShadow
          onRequestClose={() => setOpen(false)}
        >
          <button
            type="button"
            className="st-period__button"
            title={`${shortDate(range.from)} – ${shortDate(range.to)}${then ? `, compared with ${compareName(compare).toLowerCase()}` : ''}`}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <Calendar size={16} aria-hidden="true" />
            <span>{period === 'custom' ? `${shortDate(range.from)} – ${shortDate(range.to)}` : periodName}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          <PopoverContent>
            {open && (
              <div className="st-period__panel" role="group" aria-label="Period">
                <div>
                  <h3>Period</h3>
                  <ul>
                    {periodsOn(today).map((item) =>
                      row(item.id, item.label, period === item.id, () => {
                        set({ period: item.id, range: item.range });
                        setOpen(false);
                      }),
                    )}
                  </ul>
                </div>
                <div>
                  <h3>Compare with</h3>
                  <ul>
                    {COMPARES.map((item) =>
                      row(item.id, item.label, compare === item.id, () => set({ compare: item.id })),
                    )}
                  </ul>
                  <h3>Own dates</h3>
                  <div className="st-period__dates">
                    <TextInput
                      id="st-from"
                      type="date"
                      labelText="From"
                      size="sm"
                      min={firstDay}
                      max={range.to}
                      value={range.from}
                      onChange={(event) =>
                        event.target.value >= firstDay &&
                        event.target.value <= range.to &&
                        daysBetween(event.target.value, range.to) <= MAX_DAYS &&
                        set({ period: 'custom', range: { ...range, from: event.target.value } })
                      }
                    />
                    <TextInput
                      id="st-to"
                      type="date"
                      labelText="To"
                      size="sm"
                      min={range.from}
                      max={today}
                      value={range.to}
                      onChange={(event) =>
                        event.target.value >= range.from &&
                        event.target.value <= today &&
                        daysBetween(range.from, event.target.value) <= MAX_DAYS &&
                        set({ period: 'custom', range: { ...range, to: event.target.value } })
                      }
                    />
                  </div>
                </div>
              </div>
            )}
          </PopoverContent>
        </Popover>
        <IconButton
          kind="ghost"
          size="sm"
          align="bottom"
          wrapperClasses="st-step"
          label="Later"
          disabled={!can(1)}
          onClick={() => move(1)}
        >
          <ChevronRight />
        </IconButton>
      </div>
      <BatchFilter
        id="statistics"
        label="Statistics"
        categories={FILTERS.map((key) => ({ key, label: dimension(key).label, options: options[key] }))}
        applied={filter}
        onApply={(next) => set({ filter: next })}
        onReset={() => set({ filter: {} })}
      />
    </div>
  );
}
const shortDate = (day: string) => `${dayMonthLabel(day)} ${day.slice(0, 4)}`;
/** Only there while something is filtered. */
export function FilterChips() {
  const { data, filter, set } = useStats();
  const chosen = Object.entries(filter).flatMap(([key, ids]) => ids.map((id) => ({ key, id })));
  if (!chosen.length) return null;
  return (
    <div className="st-chips">
      <span>Only</span>
      {chosen.map(({ key, id }) => (
        <Tag
          key={key + id}
          type="high-contrast"
          size="md"
          filter
          title="Remove filter"
          onClose={() => set({ filter: { ...filter, [key]: filter[key].filter((item) => item !== id) } })}
        >
          {dimension(key).name(id, data)}
        </Tag>
      ))}
      <button type="button" className="st-link" onClick={() => set({ filter: {} })}>
        Remove all
      </button>
    </div>
  );
}

/** A panel with charts in it can be saved as a picture too. */
export function Panel({
  title,
  meta,
  top,
  children,
}: {
  title?: string;
  meta?: ReactNode;
  top?: ReactNode;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  return (
    <aside ref={panel} className="st-panel" aria-label={title ?? 'Details'}>
      {top}
      {title && (
        <header>
          <h2>{title}</h2>
          <PngButton of={panel} title={title} />
          {meta && <p>{meta}</p>}
        </header>
      )}
      {children}
    </aside>
  );
}
export const Part = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <section className="st-part">
    <div>
      <h3>{title}</h3>
      {action}
    </div>
    {children}
  </section>
);

/** A click narrows the whole page to it, a second click takes that back. */
export function useNarrow() {
  const { filter, set } = useStats();
  return (key: string, id: string) => {
    if (id === NO_GROUP) return;
    const on = filter[key]?.includes(id);
    set({ filter: { ...filter, [key]: on ? filter[key].filter((item) => item !== id) : [id] } });
  };
}
