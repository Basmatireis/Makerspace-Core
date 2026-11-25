import { ContainedList, ContainedListItem, Tag } from '@carbon/react';
import { initials } from '../../features/kiosk/components/format';
import { useProto } from './protoState';

// Copy of the kiosk PresencePanel: the prototype's people carry plain HH:MM strings instead of API visits, and the
// hint depends on what a tap offers.
export function PresenceList({ onSelect }: { onSelect: (personId: string) => void }) {
  const { people, tapCheckOut, tabletUpload } = useProto();
  const sorted = [...people].sort((a, b) => a.since.localeCompare(b.since));
  const hint =
    tapCheckOut && tabletUpload
      ? 'Tap your name to check out or upload files.'
      : tapCheckOut
        ? 'Leaving? Tap your name to check out.'
        : 'Tap your name for your files.';
  return (
    <aside className="tablet-presence">
      <ContainedList
        kind="on-page"
        size="xl"
        label={
          <span className="tablet-presence__label">
            Currently here
            <Tag type="cool-gray" size="sm">
              {people.length}
            </Tag>
          </span>
        }
      >
        {sorted.length === 0 && <ContainedListItem>Nobody is checked in.</ContainedListItem>}
        {sorted.map((person) => (
          <ContainedListItem key={person.id} className="tablet-person" onClick={() => onSelect(person.id)}>
            <span className="tablet-person__row">
              <span className="tablet-person__avatar" aria-hidden="true">
                {initials(person.name)}
              </span>
              <span className="tablet-person__name">{person.name}</span>
              <span className="tablet-person__since">since {person.since}</span>
            </span>
          </ContainedListItem>
        ))}
      </ContainedList>
      <p className="tablet-presence__hint">{hint}</p>
    </aside>
  );
}
