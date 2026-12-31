import { ComboBox } from '@carbon/react';
import { UserAvatarFilled } from '@carbon/icons-react';
import { keepPreviousData, useQuery, type QueryKey } from '@tanstack/react-query';
import { Fragment, useState, type ReactNode } from 'react';
import { formatTime } from '../../app/dateTime';
import { useCurrentUser } from '../auth/auth';
import { hasPermission } from '../auth/permissions';
import { useDebouncedValue } from '../events/useDebouncedValue';
import './person-picker.scss';

/** From this many letters on everybody is searched. */
const SEARCH_FROM = 3;
/** One letter less finds only whole names, so that Bo and Li can be found too. */
const WHOLE_NAME_FROM = SEARCH_FROM - 1;
const FOUND_LIMIT = 25;
const HERE_LIMIT = 200;

/** A person or organization as the search endpoints return it. */
export type PickerItem = {
  displayName: string;
  kind?: 'person' | 'organization';
  checkedInAt?: string;
  sharesName?: boolean;
  email?: string;
  profileImageUrl?: string;
};

/** The endpoint a picker searches. */
export type PickerSource<T extends PickerItem> = {
  queryKey: QueryKey;
  search: (
    params: { search?: string; checkedIn?: boolean; limit?: number },
    options: { signal: AbortSignal },
  ) => Promise<{ items: T[] }>;
  itemKey: (item: T) => string;
};

type Hint = { hint: string; disabled: true };
const isHint = (row: PickerItem | Hint): row is Hint => 'hint' in row;

/** What stands in the field; a shared name carries the address, so the choice stays recognizable. */
function labelOf(item: PickerItem): string {
  if (item.kind === 'organization') return `${item.displayName} (organization)`;
  return item.sharesName ? `${item.displayName} · ${item.email ?? 'no e-mail address'}` : item.displayName;
}

const contains = (item: PickerItem, text: string) =>
  labelOf(item).toLowerCase().includes(text) || (item.email ?? '').toLowerCase().includes(text);
const hasWord = (item: PickerItem, word: string) => item.displayName.toLowerCase().split(/\s+/).includes(word);

/** An address too long for its row breaks before the @. */
const breakable = (address: string) =>
  address.split(/(?=@)/).map((part, index) => (
    <Fragment key={part}>
      {index > 0 && <wbr />}
      {part}
    </Fragment>
  ));

function PickerRow({ item }: { item: PickerItem }) {
  if (item.kind === 'organization') return labelOf(item);
  const address = item.email ?? (item.sharesName ? 'No e-mail address' : undefined);
  return (
    <span className="person-picker__row">
      {item.sharesName &&
        (item.profileImageUrl ? (
          <img className="person-avatar person-avatar--sm" src={item.profileImageUrl} alt="" />
        ) : (
          <UserAvatarFilled size={32} className="person-picker__no-photo" aria-hidden="true" />
        ))}
      <span className="person-picker__text">
        <span className="person-picker__name">{item.displayName}</span>
        {address && <span className="person-picker__address">{breakable(address)}</span>}
        {item.checkedInAt && (
          <span className="person-picker__here">
            <span>
              <span className="person-picker__here-words">Here since </span>
              {formatTime(item.checkedInAt)}
            </span>
          </span>
        )}
      </span>
    </span>
  );
}

export type PersonPickerProps<T extends PickerItem> = {
  id: string;
  titleText: string;
  placeholder?: string;
  helperText?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  invalid?: boolean;
  invalidText?: string;
  value: T | null;
  onChange: (item: T | null) => void;
  source: PickerSource<T>;
  /** Entries the caller knows already; a search finds them too. */
  known?: T[];
  /** Leaves out what cannot be chosen here. */
  accepts?: (item: T) => boolean;
};

/**
 * Picks one person (or organization). Before anybody types, only the people who are checked in are offered; everybody
 * else appears from three letters on. People who are here are marked and come first. Two people with exactly the same
 * name are told apart by photo and e-mail address.
 */
export function PersonPicker<T extends PickerItem>({
  value: given,
  onChange,
  source,
  known = [],
  accepts = () => true,
  disabled,
  ...field
}: PersonPickerProps<T>) {
  const { itemKey } = source;
  const seesWhoIsHere = hasPermission(useCurrentUser(), 'attendance.read');
  // The parent may know the chosen person only by name; what the search said about them stays in the field.
  const [picked, setPicked] = useState<T | null>(null);
  const value = given && picked && itemKey(picked) === itemKey(given) ? picked : given;
  const [typed, setTyped] = useState(value ? labelOf(value) : '');
  // Nothing is asked for before the field is used, so a closed dialog or filter row costs no request.
  const [used, setUsed] = useState(false);
  // While the field shows the chosen person, the list is the one of an empty field.
  const text = value && typed === labelOf(value) ? '' : typed.trim().toLowerCase();
  const letters = Array.from(text).length;
  const search = useDebouncedValue(text);
  const settled = search === text;

  const here = useQuery({
    queryKey: [...source.queryKey, 'here'],
    queryFn: ({ signal }) => source.search({ checkedIn: true, limit: HERE_LIMIT }, { signal }),
    enabled: used && seesWhoIsHere && !disabled,
  });
  const found = useQuery({
    queryKey: [...source.queryKey, 'search', search],
    queryFn: ({ signal }) => source.search({ search, limit: FOUND_LIMIT }, { signal }),
    enabled: Array.from(search).length >= WHOLE_NAME_FROM && !disabled,
    placeholderData: keepPreviousData,
  });

  const matches = (item: T) => (letters >= SEARCH_FROM ? contains(item, text) : hasWord(item, text));
  const candidates = [
    ...(here.data?.items ?? []).filter((item) => contains(item, text)),
    ...(letters >= WHOLE_NAME_FROM ? [...(found.data?.items ?? []), ...known].filter(matches) : []),
  ].filter(accepts);
  if (value && !text && !candidates.some((item) => itemKey(item) === itemKey(value))) candidates.unshift(value);
  const rows = candidates.filter(
    (item, index) => candidates.findIndex((other) => itemKey(other) === itemKey(item)) === index,
  );

  const hint = (): string | null => {
    if (letters < SEARCH_FROM && !(letters === WHOLE_NAME_FROM && rows.length > 0))
      return rows.length > 0
        ? `Type ${SEARCH_FROM} letters to find everybody else`
        : `Type ${SEARCH_FROM} letters to search`;
    if (found.isError) return 'The search did not work. Try again.';
    if (rows.length > 0) return null;
    return !settled || found.isFetching ? 'Searching…' : 'Nobody found';
  };
  const hintText = hint();
  // Above the people: below a long list nobody would see it.
  const items: (T | Hint)[] = hintText ? [{ hint: hintText, disabled: true }, ...rows] : rows;

  return (
    <div className="person-picker" onFocusCapture={() => setUsed(true)}>
      <ComboBox<T | Hint>
        {...field}
        autoAlign
        disabled={disabled}
        items={items}
        itemToString={(row) => (row && !isHint(row) ? labelOf(row) : '')}
        itemToElement={(row) =>
          isHint(row) ? <span className="person-picker__hint">{row.hint}</span> : <PickerRow item={row} />
        }
        selectedItem={value}
        // The rows are filtered above, together with what the server found.
        shouldFilterItem={() => true}
        onInputChange={setTyped}
        onChange={({ selectedItem }) => {
          const item = selectedItem && !isHint(selectedItem) ? selectedItem : null;
          setPicked(item);
          onChange(item);
        }}
      />
    </div>
  );
}
