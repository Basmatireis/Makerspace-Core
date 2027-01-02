import { Button } from '@carbon/react';
import { ArrowDown, Close, Locked, Unlocked, UserFollow } from '@carbon/icons-react';
import type { SupervisorRow } from '../../api/generated/models';
import { StaffingPicture } from './StaffingParts';
import { isTodo, TODO_OPTIONS, todoReason, type TodoKind } from './staffing';

const SHOWN = 3;

const CARDS: Record<TodoKind, { icon: typeof Locked; action: string }> = {
  give: { icon: Unlocked, action: 'Mark as given' },
  take: { icon: Locked, action: 'Mark as taken away' },
  ready: { icon: UserFollow, action: 'Make supervisor' },
};

/**
 * What is waiting for someone, each person with the one action they need. A card shows three people; the rest are one
 * click away as a filter of the table below, where they can also be handled together.
 */
export function StaffingTodos({
  rows,
  can,
  withPhotos,
  pending,
  shown,
  onAction,
  onOpen,
  onShowAll,
}: {
  rows: SupervisorRow[];
  can: Record<TodoKind, boolean>;
  /** Whether the viewer may see photos. */
  withPhotos: boolean;
  pending: boolean;
  /** Whether the table is filtered to the people of a card. */
  shown: (kind: TodoKind) => boolean;
  onAction: (kind: TodoKind, row: SupervisorRow) => void;
  onOpen: (personId: string) => void;
  onShowAll: (kind: TodoKind) => void;
}) {
  const cards = TODO_OPTIONS.map(({ id, label }) => ({
    id,
    label,
    people: rows.filter((row) => isTodo(row, id)).sort((a, b) => a.name.localeCompare(b.name)),
  })).filter((card) => card.people.length > 0);
  if (cards.length === 0) return null;
  return (
    <section className="st-todos" aria-label="To do">
      {cards.map(({ id, label, people }) => {
        const { icon: Icon, action } = CARDS[id];
        return (
          <section key={id} className="st-todo" aria-labelledby={`staffing-todo-${id}`}>
            <h2 id={`staffing-todo-${id}`}>
              <Icon size={20} /> {label} <span>{people.length}</span>
            </h2>
            <ul>
              {people.slice(0, SHOWN).map((row) => (
                <li key={row.personId}>
                  <button type="button" className="st-todo__who" onClick={() => onOpen(row.personId)}>
                    <StaffingPicture row={row} withPhoto={withPhotos} />
                    <span>
                      {row.name}
                      <small>{todoReason(row, id)}</small>
                    </span>
                  </button>
                  {can[id] && (
                    <Button
                      kind="ghost"
                      size="lg"
                      disabled={pending}
                      aria-label={`${action}: ${row.name}`}
                      onClick={() => onAction(id, row)}
                    >
                      {action}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {(people.length > SHOWN || shown(id)) && (
              <Button
                kind="ghost"
                size="md"
                className="st-todo__all"
                aria-pressed={shown(id)}
                renderIcon={shown(id) ? Close : ArrowDown}
                onClick={() => onShowAll(id)}
              >
                {shown(id) ? 'Show everyone again' : `Show all ${people.length} in the table`}
              </Button>
            )}
          </section>
        );
      })}
    </section>
  );
}
