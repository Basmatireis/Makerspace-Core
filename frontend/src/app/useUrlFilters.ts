import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { FilterValues } from './BatchFilter';

// An id may itself hold a comma (a process name), so it is escaped before the ids are joined with commas.
const escape = (id: string) => id.replace(/%/g, '%25').replace(/,/g, '%2C');
const unescape = (id: string) => id.replace(/%2C/g, ',').replace(/%25/g, '%');

/**
 * The applied filters of a list, kept in the address so that a reload, the Back button and a shared link keep them.
 * `keys` is a constant of the page. `setFilters` takes further parameters to change in the same step, because the
 * router does not queue two changes of the address.
 */
export function useUrlFilters(keys: readonly string[]) {
  const [params, setParams] = useSearchParams();
  const applied = new URLSearchParams(
    keys.flatMap((key): [string, string][] => (params.get(key) ? [[key, params.get(key) ?? '']] : [])),
  ).toString();
  const filters = useMemo(
    () =>
      Object.fromEntries(
        [...new URLSearchParams(applied)].map(([key, value]) => [key, value.split(',').filter(Boolean).map(unescape)]),
      ) as FilterValues,
    [applied],
  );
  const setFilters = useCallback(
    (values: Partial<FilterValues>, others: Record<string, string | null> = {}) =>
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          const patch = {
            ...Object.fromEntries(keys.map((key) => [key, (values[key] ?? []).map(escape).join(',')])),
            ...others,
          };
          for (const [key, value] of Object.entries(patch)) {
            if (value) next.set(key, value);
            else next.delete(key);
          }
          return next;
        },
        { replace: true },
      ),
    [keys, setParams],
  );
  return [filters, setFilters] as const;
}
