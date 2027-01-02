/* eslint-disable react-refresh/only-export-components -- the period controls and the values they write belong together */
import { RadioButton, RadioButtonGroup } from '@carbon/react';
import type { FilterCategory, FilterValues } from '../BatchFilter';
import { FuzzySelectField } from './FuzzyComboBox';
import { DateInput } from '../DateInput';
import { PAST_PERIODS, parsePreset, periodName, periodOptions, resolvePeriod, type PeriodPreset } from '../period';

/** URL parameters and filter keys of a period; `from` and `to` belong to a custom range. */
export const PERIOD_KEYS = ['period', 'from', 'to'];

/** The period the filter values name; `coming` for lists of things to come. */
export function periodOf(values: FilterValues, coming = false) {
  const [preset, from, to] = PERIOD_KEYS.map((key) => values[key]?.[0]);
  return resolvePeriod(parsePreset(preset, from, to), from, to, undefined, coming);
}

/** The two days of a custom range. */
export function PeriodDates({
  idPrefix,
  from,
  to,
  set,
}: {
  idPrefix: string;
  from: string;
  to: string;
  set: (key: 'from' | 'to', value: string) => void;
}) {
  return (
    <>
      <DateInput id={`${idPrefix}-from`} labelText="From" value={from} onChange={(value) => set('from', value)} />
      <DateInput
        id={`${idPrefix}-to`}
        labelText="Through"
        value={to}
        invalid={Boolean(from && to && from > to)}
        invalidText="Must not be before From"
        onChange={(value) => set('to', value)}
      />
    </>
  );
}

/** A period as a column of the filter panel: the usual periods, and two days for a custom range. */
export function periodCategory({
  label = 'Period',
  presets = PAST_PERIODS,
}: { label?: string; presets?: PeriodPreset[] } = {}): FilterCategory {
  return {
    key: 'period',
    label,
    keys: PERIOD_KEYS,
    render: ({ idPrefix, staged, set }) => {
      const [from = '', to = ''] = [staged.from?.[0], staged.to?.[0]];
      const preset = parsePreset(staged.period?.[0], from, to);
      return (
        <>
          <RadioButtonGroup
            legendText={<span className="cds--visually-hidden">{label}</span>}
            name={`${idPrefix}-preset`}
            orientation="vertical"
            valueSelected={preset}
            onChange={(value) => {
              set('period', value === 'all' ? [] : [String(value)]);
              if (value !== 'custom') {
                set('from', []);
                set('to', []);
              }
            }}
          >
            {periodOptions(presets).map((option) => (
              <RadioButton key={option.id} id={`${idPrefix}-${option.id}`} value={option.id} labelText={option.label} />
            ))}
          </RadioButtonGroup>
          {preset === 'custom' && (
            <PeriodDates
              idPrefix={idPrefix}
              from={from}
              to={to}
              set={(key, value) => {
                set('period', ['custom']);
                set(key, value ? [value] : []);
              }}
            />
          )}
        </>
      );
    },
    describe: (values) => {
      const period = periodOf(values);
      return period.preset === 'all' ? null : periodName(period);
    },
  };
}

/** A period in a row of comboboxes that apply at once; a custom range adds its two days. */
export function PeriodField({
  id,
  values,
  onChange,
}: {
  id: string;
  /** The applied value of each of `PERIOD_KEYS`, '' without one. */
  values: (key: string) => string;
  onChange: (patch: Record<string, string | null>) => void;
}) {
  const [from, to] = [values('from'), values('to')];
  const preset = parsePreset(values('period'), from, to);
  return (
    <>
      <FuzzySelectField
        id={id}
        titleText="Period"
        placeholder="Any time"
        size="md"
        options={periodOptions(PAST_PERIODS.filter((option) => option !== 'all'))}
        value={preset === 'all' ? null : preset}
        onChange={(next) => onChange({ period: next, from: null, to: null })}
      />
      {preset === 'custom' && (
        <PeriodDates
          idPrefix={id}
          from={from}
          to={to}
          set={(key, value) => onChange({ period: 'custom', [key]: value || null })}
        />
      )}
    </>
  );
}
