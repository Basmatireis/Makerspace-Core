import { ComboBox } from '@carbon/react';
import { keepPreviousData, useQuery, type QueryKey } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatTime } from '../../app/dateTime';
import { useCurrentUser } from '../auth/auth';
import { hasPermission } from '../auth/permissions';
import { useDebouncedValue } from '../events/useDebouncedValue';
import { addressLine, personLabel, type NamedPerson } from './personAddress';
import { PersonPhoto } from './PersonPhoto';
import './person-picker.scss';

/** From this many letters on everybody is searched. */
const SEARCH_FROM = 3;
/** One letter less finds only whole names, so that Bo and Li can be found too. */
const WHOLE_NAME_FROM = SEARCH_FROM - 1;
const FOUND_LIMIT = 25;
const HERE_LIMIT = 200;

/** A person or organization as the search endpoints return it. */
export type PickerItem = NamedPerson & {
  kind?: 'person' | 'organization';
  checkedInAt?: string;
};

/** The endpoint a picker searches. */
export type PickerSource<T extends PickerItem> = {
  queryKey: QueryKey;
  search: (
    params: { search?: string; checkedIn?: boolean; limit?: number },
    options: { signal: AbortSignal },
  ) => Promise<{ items: T[] }>;
  itemKey: (item: T) => string;
  /** Set where only the team can be picked: visitors who are here would not help. */
  withoutPresent?: boolean;
};

type Hint = { hint: string; disabled: true };
const isHint = (row: PickerItem | Hint): row is Hint => 'hint' in row;

/** What stands in the field, so that the choice stays recognizable. */
const labelOf = (item: PickerItem) =>
  item.kind === 'organization' ? `${item.displayName} (organization)` : personLabel(item);

const contains = (item: PickerItem, text: string) =>
  labelOf(item).toLowerCase().includes(text) || (item.email ?? '').toLowerCase().includes(text);
const hasWord = (item: PickerItem, word: string) => item.displayName.toLowerCase().split(/\s+/).includes(word);

function PickerRow({ item, personId }: { item: PickerItem; personId: string }) {
  if (item.kind === 'organization') return labelOf(item);
  const address = addressLine(item);
  return (
    <span className="person-picker__row">
      <PersonPhoto person={item} personId={personId} />
      <span className="person-picker__text">
        <span className="person-picker__name">{item.displayName}</span>
        {address && <span className="person-picker__address">{address}</span>}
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
  hideLabel?: boolean;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  invalid?: boolean;
  invalidText?: string;
  value: T | null;
  onChange: (item: T | null) => void;
  source: PickerSource<T>;
  /** Entries the caller knows already; a search finds them too. */
  known?: T[];
  /** Offered before anybody types, for example the members of the group. */
  suggestions?: T[];
  /** Nobody else can be chosen, so the field does not ask for a search. */
  onlySuggestions?: boolean;
  /** Empties the field after each choice, for adding one person after the other. */
  clearOnPick?: boolean;
  /** Leaves out what cannot be chosen here. */
  accepts?: (item: T) => boolean;
};

/**
 * Picks one person (or organization). Before anybody types, only the people who are checked in and the suggestions are
 * offered; everybody else appears from three letters on. People who are here are marked and come first. Everybody is shown with
 * photo and e-mail address, which also tell two people with exactly the same name apart.
 */
export function PersonPicker<T extends PickerItem>({
  value: given,
  onChange,
  source,
  known = [],
  suggestions = [],
  onlySuggestions = false,
  clearOnPick = false,
  accepts = () => true,
  disabled,
  ...field
}: PersonPickerProps<T>) {
  const { itemKey } = source;
  const seesWhoIsHere = hasPermission(useCurrentUser(), 'attendance.read') && !source.withoutPresent;
  // The parent may know the chosen person only by name; what the search said about them stays in the field.
  const [picked, setPicked] = useState<T | null>(null);
  const value = given && picked && itemKey(picked) === itemKey(given) ? picked : given;
  const [typed, setTyped] = useState(value ? labelOf(value) : '');
  // Nothing is asked for before the field is used, so a closed dialog or filter row costs no request.
  const [used, setUsed] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (round > 0) root.current?.querySelector('input')?.focus();
  }, [round]);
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
    enabled: Array.from(search).length >= WHOLE_NAME_FROM && !disabled && !onlySuggestions,
    placeholderData: keepPreviousData,
  });

  const matches = (item: T) => (letters >= SEARCH_FROM ? contains(item, text) : hasWord(item, text));
  const candidates = [
    ...suggestions.filter((item) => contains(item, text)),
    ...(here.data?.items ?? []).filter((item) => contains(item, text)),
    ...(letters >= WHOLE_NAME_FROM ? [...(found.data?.items ?? []), ...known].filter(matches) : []),
  ].filter(accepts);
  if (value && !text && !candidates.some((item) => itemKey(item) === itemKey(value))) candidates.unshift(value);
  const rows = candidates.filter(
    (item, index) => candidates.findIndex((other) => itemKey(other) === itemKey(item)) === index,
  );

  const hint = (): string | null => {
    if (onlySuggestions) return rows.length > 0 ? null : 'Nobody found';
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
    <div ref={root} className="person-picker" onFocusCapture={() => setUsed(true)}>
      <ComboBox<T | Hint>
        {...field}
        key={round}
        autoAlign
        disabled={disabled}
        items={items}
        itemToString={(row) => (row && !isHint(row) ? labelOf(row) : '')}
        itemToElement={(row) =>
          isHint(row) ? (
            <span className="person-picker__hint">{row.hint}</span>
          ) : (
            <PickerRow item={row} personId={itemKey(row)} />
          )
        }
        selectedItem={value}
        // The rows are filtered above, together with what the server found.
        shouldFilterItem={() => true}
        onInputChange={setTyped}
        onChange={({ selectedItem }) => {
          const item = selectedItem && !isHint(selectedItem) ? selectedItem : null;
          // Carbon also reports a new value it was given; that is no choice of the person.
          if ((item && itemKey(item)) === (given && itemKey(given))) return;
          setPicked(clearOnPick ? null : item);
          onChange(item);
          if (clearOnPick && item) {
            setTyped('');
            setRound(round + 1);
          }
        }}
      />
    </div>
  );
}
