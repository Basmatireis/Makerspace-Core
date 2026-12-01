import { ContainedList, ContainedListItem, Tag } from '@carbon/react';
import type { PublicPresence } from '../../../api/generated/models';
import { formatTime, initials } from './format';

export function PresencePanel({
  items,
  onSelect,
  canCheckOut = false,
  canUpload = false,
}: {
  items: PublicPresence[];
  /** A tap on a name opens that person's screen. */
  onSelect: (visit: PublicPresence) => void;
  /** The person screen offers Check out (tap check-out is on). */
  canCheckOut?: boolean;
  /** The person screen offers Upload files (visitor uploads are on). */
  canUpload?: boolean;
}) {
  const hint =
    canCheckOut && canUpload
      ? 'Tap your name to check out or upload files.'
      : canCheckOut
        ? 'Tap your name to check out.'
        : canUpload
          ? 'Tap your name to upload files.'
          : null;
  const sorted = [...items].sort((a, b) => a.checkedInAt.localeCompare(b.checkedInAt));

  return (
    <aside className="tablet-presence">
      <ContainedList
        kind="on-page"
        size="xl"
        label={
          <span className="tablet-presence__label">
            Currently here
            <Tag type="cool-gray" size="sm">
              {items.length}
            </Tag>
          </span>
        }
      >
        {sorted.length === 0 && <ContainedListItem>Nobody is checked in.</ContainedListItem>}
        {sorted.map((visit) => (
          <ContainedListItem key={visit.visitId} className="tablet-person" onClick={() => onSelect(visit)}>
            <span className="tablet-person__row">
              <span className="tablet-person__avatar" aria-hidden="true">
                {initials(visit.displayName)}
              </span>
              <span className="tablet-person__name">{visit.displayName}</span>
              <span className="tablet-person__since">since {formatTime(visit.checkedInAt)}</span>
            </span>
          </ContainedListItem>
        ))}
      </ContainedList>
      {hint && items.length > 0 && <p className="tablet-presence__hint">{hint}</p>}
    </aside>
  );
}
