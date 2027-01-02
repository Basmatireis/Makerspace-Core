import { PERIOD_KEYS, periodCategory, periodOf } from '../../app/components/periodCategory';
import { useUrlState } from '../machinelogbook/shared/DirectoryTable';

const category = periodCategory();

/** The period filter of both Payments tabs, kept in the URL (`period`, and `from`/`to` for a custom range). */
export function usePeriodFilter() {
  const url = useUrlState('');
  const period = periodOf(Object.fromEntries(PERIOD_KEYS.map((key) => [key, url.list(key)])));
  const note = (
    <p className="sales-period-note" aria-live="polite">
      <strong>{period.label}</strong> · {period.note}
    </p>
  );
  return { period, category, note };
}
