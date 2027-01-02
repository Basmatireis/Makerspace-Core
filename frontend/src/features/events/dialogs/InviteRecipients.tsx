import { Accordion, AccordionItem, Checkbox, InlineLoading, Search } from '@carbon/react';
import type { UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';
import type { EventInvitationPreview, EventInvitee } from '../../../api/generated/models';
import { PersonLine } from '../../users/PersonLine';
import { eventMutationMessage } from '../errors';

/** From this many people on the list gets a search. */
const SEARCH_FROM = 8;

/** Why fewer people are invited than the picked roles and names suggest; empty when nobody is left out. */
function leftOut({ alreadyInvited, withoutAccess }: EventInvitationPreview) {
  const parts = [];
  if (alreadyInvited) parts.push(`${alreadyInvited} already invited`);
  if (withoutAccess) parts.push(`${withoutAccess} without an account that can see events`);
  return parts.length ? `Left out: ${parts.join(', ')}.` : '';
}

/**
 * Who gets the invitation, before it is sent: how many people, on demand who they are, each with a checkbox to leave
 * them out, and who is left out anyway. It keeps its height while roles and people are picked, so the dialog does not
 * jump.
 */
export function InviteRecipients({
  picked,
  preview,
  excluded,
  onExcludedChange,
}: {
  /** Whether any role or person is picked yet. */
  picked: boolean;
  preview: UseQueryResult<EventInvitationPreview>;
  /** Ids of the people who are not to be invited. */
  excluded: ReadonlySet<string>;
  onExcludedChange: (excluded: ReadonlySet<string>) => void;
}) {
  const people = preview.data?.people ?? [];
  const note = preview.data ? leftOut(preview.data) : '';
  const invited = people.filter((person) => !excluded.has(person.personId)).length;
  const count =
    invited < people.length
      ? `${invited} of ${people.length} people will be invited`
      : invited === 1
        ? '1 person will be invited'
        : `${invited} people will be invited`;
  let content;
  if (!picked)
    content = <p className="ev-recipients__line ev-secondary">Pick roles or people to see who is invited.</p>;
  else if (preview.isPending) content = <InlineLoading description="Counting people…" />;
  else if (!preview.data)
    content = (
      <p className="ev-recipients__line ev-secondary">
        Cannot tell who will be invited. {eventMutationMessage(preview.error)}
      </p>
    );
  else if (people.length === 0)
    content = (
      <p className="ev-recipients__line" role="status">
        Nobody new to invite
      </p>
    );
  else
    content = (
      <Accordion isFlush size="md">
        <AccordionItem title={count}>
          <RecipientList people={people} excluded={excluded} onExcludedChange={onExcludedChange} />
        </AccordionItem>
      </Accordion>
    );
  return (
    <div className="ev-recipients">
      {content}
      {/* Read out alone, so that opening the list does not read all of it. */}
      <span className="cds--visually-hidden" role="status">
        {picked && people.length > 0 && count}
      </span>
      {picked && note && <p className="ev-recipients__note">{note}</p>}
    </div>
  );
}

function RecipientList({
  people,
  excluded,
  onExcludedChange,
}: {
  people: EventInvitee[];
  excluded: ReadonlySet<string>;
  onExcludedChange: (excluded: ReadonlySet<string>) => void;
}) {
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const shown = people.filter(
    (person) =>
      !needle || `${person.firstName} ${person.lastName} ${person.email ?? ''}`.toLowerCase().includes(needle),
  );
  const invited = shown.filter((person) => !excluded.has(person.personId)).length;
  const setInvited = (changed: EventInvitee[], invite: boolean) => {
    const next = new Set(excluded);
    for (const person of changed) {
      if (invite) next.delete(person.personId);
      else next.add(person.personId);
    }
    onExcludedChange(next);
  };
  return (
    <>
      {people.length >= SEARCH_FROM && (
        <Search
          id="ev-recipients-search"
          size="md"
          labelText="Search the people to invite"
          placeholder="Search by name or e-mail"
          value={search}
          onChange={(change) => setSearch(change.target.value)}
        />
      )}
      {people.length > 1 && (
        <div className="ev-recipients__all">
          <Checkbox
            id="ev-recipients-all"
            labelText={needle ? 'Everybody found' : 'Everybody'}
            disabled={shown.length === 0}
            checked={shown.length > 0 && invited === shown.length}
            indeterminate={invited > 0 && invited < shown.length}
            onChange={(_change, { checked }) => setInvited(shown, checked)}
          />
        </div>
      )}
      <ul
        // With a search the list keeps its height, so that the dialog does not jump while typing.
        className={`ev-recipients__people${people.length >= SEARCH_FROM ? ' ev-recipients__people--long' : ''}`}
        aria-label="Recipients"
      >
        {shown.map((person) => (
          <li key={person.personId}>
            <Checkbox
              id={`ev-recipient-${person.personId}`}
              labelText={
                <PersonLine
                  person={{ ...person, displayName: `${person.firstName} ${person.lastName}` }}
                  personId={person.personId}
                />
              }
              checked={!excluded.has(person.personId)}
              onChange={(_change, { checked }) => setInvited([person], checked)}
            />
          </li>
        ))}
        {shown.length === 0 && <li className="ev-secondary">Nobody matches.</li>}
      </ul>
    </>
  );
}
