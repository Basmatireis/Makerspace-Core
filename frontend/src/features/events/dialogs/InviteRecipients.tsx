import { Accordion, AccordionItem, InlineLoading } from '@carbon/react';
import type { UseQueryResult } from '@tanstack/react-query';
import type { EventInvitationPreview } from '../../../api/generated/models';
import { personLabel } from '../../users/personAddress';
import { eventMutationMessage } from '../errors';

/** Why fewer people are invited than the picked roles and names suggest; empty when nobody is left out. */
function leftOut({ alreadyInvited, withoutAccess }: EventInvitationPreview) {
  const parts = [];
  if (alreadyInvited) parts.push(`${alreadyInvited} already invited`);
  if (withoutAccess) parts.push(`${withoutAccess} without an account that can see events`);
  return parts.length ? `Left out: ${parts.join(', ')}.` : '';
}

/**
 * Who gets the invitation, before it is sent: how many people, their names on demand, and who is left out. It keeps
 * its height while roles and people are picked, so the dialog does not jump.
 */
export function InviteRecipients({
  picked,
  preview,
}: {
  /** Whether any role or person is picked yet. */
  picked: boolean;
  preview: UseQueryResult<EventInvitationPreview>;
}) {
  const people = preview.data?.people ?? [];
  const note = preview.data ? leftOut(preview.data) : '';
  const count = people.length === 1 ? '1 person will be invited' : `${people.length} people will be invited`;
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
          <div className="ev-recipients__names" role="region" aria-label="People who will be invited" tabIndex={0}>
            <ul>
              {people.map((person) => (
                <li key={person.personId}>
                  {personLabel({ ...person, displayName: `${person.firstName} ${person.lastName}` })}
                </li>
              ))}
            </ul>
          </div>
        </AccordionItem>
      </Accordion>
    );
  return (
    <div className="ev-recipients">
      {content}
      {/* Read out alone, so that opening the names does not read them all. */}
      <span className="cds--visually-hidden" role="status">
        {picked && people.length > 0 && count}
      </span>
      {picked && note && <p className="ev-recipients__note">{note}</p>}
    </div>
  );
}
