/* eslint-disable react-refresh/only-export-components -- the filter component and its value helpers belong together */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button, Checkbox, CheckboxGroup, Popover, PopoverContent, RadioButton, RadioButtonGroup } from '@carbon/react';
import { Filter } from '@carbon/icons-react';
import { useFilterPanelPlace } from './components/useFilterPanelPlace';
import './batchFilter.scss';

/** Staged or applied selection: category key -> chosen ids. Single-value criteria (a date, one customer) use a list of at most one id. */
export type FilterValues = Record<string, string[]>;

/** `count` stands behind the label in the panel, not on the tag of an applied filter. */
export type FilterChoice = { id: string; label: string; count?: number };

export type FilterCategory = {
  key: string;
  /** Column heading and checkbox group legend. */
  label: string;
  options?: FilterChoice[];
  helperText?: string;
  /** Radio buttons instead of checkboxes, for a criterion that holds at most one value (e.g. a server filter that takes a single status). */
  single?: boolean;
  /** Every key this category writes; defaults to `[key]`. A custom column may own several (a date range). */
  keys?: string[];
  /** Replaces the checkbox list, e.g. with dates or a combobox. */
  render?: (context: {
    idPrefix: string;
    staged: FilterValues;
    set: (key: string, value: string[]) => void;
  }) => ReactNode;
  /** For a category with `render`: what is applied in a few words, or null. All its keys count as one filter. */
  describe?: (values: FilterValues) => string | null;
};

type Props = {
  /** Unique per table: element ids. */
  id: string;
  /** Names the panel for assistive technology, e.g. "Jobs". */
  label: string;
  categories: FilterCategory[];
  applied: FilterValues;
  onApply: (values: FilterValues) => void;
  onReset: () => void;
};

const ANY = '__any__';
const keysOf = (category: FilterCategory) => category.keys ?? [category.key];
const choiceText = ({ label, count }: FilterChoice) => (count === undefined ? label : `${label} (${count})`);

/** Every applied filter with its words and the values that remain without it. */
export function appliedFilters(categories: FilterCategory[], applied: Partial<FilterValues>) {
  const values = Object.fromEntries(Object.entries(applied).map(([key, list]) => [key, list ?? []])) as FilterValues;
  return categories.flatMap((category) => {
    if (category.render) {
      const keys = keysOf(category);
      if (!keys.some((key) => values[key]?.length)) return [];
      const text = category.describe ? category.describe(values) : category.label;
      const without = { ...values, ...Object.fromEntries(keys.map((key) => [key, []])) };
      return text ? [{ id: category.key, text, without }] : [];
    }
    return (category.options ?? [])
      .filter((option) => values[category.key]?.includes(option.id))
      .map((option) => ({
        id: `${category.key}-${option.id}`,
        text: option.label,
        without: { ...values, [category.key]: values[category.key].filter((id) => id !== option.id) },
      }));
  });
}

/** Reads a comma separated URL parameter as the list this component works with. */
export const toList = (value: string | null | undefined) => (value ?? '').split(',').filter(Boolean);
/** Turns applied values into a URL parameter patch (empty -> null). */
export const toPatch = (values: FilterValues, keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, (values[key] ?? []).join(',') || null]));

/**
 * Carbon "multiple filters with batch updates": the toolbar filter button opens a panel of filter columns. Choices are
 * staged inside the panel and only reach the table through "Apply filters".
 */
export function BatchFilter({ id, label, categories, applied, onApply, onReset }: Props) {
  const [open, setOpen] = useState(false);
  const [staged, setStaged] = useState<FilterValues>(applied);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const headingId = useId();
  useFilterPanelPlace(wrapper, panel, open);
  // A list without a single value has nothing to choose from, for example machines nobody planned maintenance for.
  const shown = categories.filter(({ render, options, helperText }) => render || options?.length || helperText);
  const count = appliedFilters(categories, applied).length;

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  };
  const toggle = () => {
    if (open) {
      close(false);
      return;
    }
    setStaged(applied);
    setOpen(true);
  };

  useEffect(() => {
    // The page stays where it is: a panel taller than the window starts at its first filter.
    if (open) panel.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    // The date picker's calendar lives outside the panel, so it counts as inside.
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target && (wrapper.current?.contains(target) || target.closest('.flatpickr-calendar'))) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const set = (key: string, value: string[]) => setStaged((current) => ({ ...current, [key]: value }));
  const toggleOption = (key: string, optionId: string, checked: boolean) =>
    setStaged((current) => {
      const list = current[key] ?? [];
      return {
        ...current,
        [key]: checked
          ? [...list.filter((item) => item !== optionId), optionId]
          : list.filter((item) => item !== optionId),
      };
    });
  const apply = () => {
    onApply(staged);
    close(true);
  };
  const reset = () => {
    setStaged({});
    onReset();
  };

  return (
    <div
      ref={wrapper}
      className="app-batch-filter"
      // The wrapper only receives Escape bubbling up from the controls inside it; it is not a control itself.
      role="presentation"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open && !(event.target as Element).closest('.flatpickr-calendar')) {
          event.stopPropagation();
          close(true);
        }
      }}
    >
      <Popover open={open} align="bottom-end" isTabTip className="app-batch-filter__popover">
        {/* Carbon places the panel below the last child before the content, so button and badge are one. */}
        <span className="app-batch-filter__anchor">
          <Button
            ref={trigger}
            hasIconOnly
            kind="ghost"
            size="md"
            renderIcon={Filter}
            tooltipPosition="bottom"
            className={`app-batch-filter__trigger${open ? ' app-batch-filter__trigger--open' : ''}${count ? ' app-batch-filter__trigger--active' : ''}`}
            iconDescription={count ? `Filters (${count} applied)` : 'Filters'}
            aria-expanded={open}
            aria-controls={`${id}-filters`}
            onClick={toggle}
          />
          {count > 0 && (
            <span className="app-batch-filter__badge" aria-hidden="true">
              {count}
            </span>
          )}
        </span>
        <PopoverContent>
          {open && (
            <div
              id={`${id}-filters`}
              ref={panel}
              className="app-batch-filter__panel"
              role="group"
              aria-labelledby={headingId}
              tabIndex={-1}
            >
              <h2 id={headingId} className="cds--visually-hidden">
                {label} filters
              </h2>
              <div className="app-batch-filter__columns">
                {shown.map((category) => (
                  <div key={category.key} className="app-batch-filter__column">
                    {category.render ? (
                      <div className="app-batch-filter__custom">
                        <p className="app-batch-filter__label">{category.label}</p>
                        {category.render({ idPrefix: `${id}-${category.key}`, staged, set })}
                      </div>
                    ) : category.single ? (
                      <RadioButtonGroup
                        legendText={category.label}
                        helperText={category.helperText}
                        name={`${id}-${category.key}`}
                        orientation="vertical"
                        valueSelected={staged[category.key]?.[0] ?? ANY}
                        onChange={(value) => set(category.key, value === ANY ? [] : [String(value)])}
                      >
                        <RadioButton id={`${id}-${category.key}-${ANY}`} value={ANY} labelText="All" />
                        {(category.options ?? []).map((option) => (
                          <RadioButton
                            key={option.id}
                            id={`${id}-${category.key}-${option.id}`}
                            value={option.id}
                            labelText={choiceText(option)}
                          />
                        ))}
                      </RadioButtonGroup>
                    ) : (
                      <CheckboxGroup legendText={category.label} helperText={category.helperText}>
                        {(category.options ?? []).map((option) => (
                          <Checkbox
                            key={option.id}
                            id={`${id}-${category.key}-${option.id}`}
                            labelText={choiceText(option)}
                            checked={(staged[category.key] ?? []).includes(option.id)}
                            onChange={(_event, { checked }) => toggleOption(category.key, option.id, checked)}
                          />
                        ))}
                      </CheckboxGroup>
                    )}
                  </div>
                ))}
              </div>
              <div className="app-batch-filter__footer">
                <Button kind="secondary" size="xl" onClick={reset}>
                  Reset filters
                </Button>
                <Button kind="primary" size="xl" onClick={apply}>
                  Apply filters
                </Button>
              </div>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
