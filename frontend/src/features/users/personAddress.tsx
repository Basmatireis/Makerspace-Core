import { Fragment } from 'react';
import type { Person } from '../../api/generated/models';

/** What tells people with the same name apart, as the API returns it with a name. */
export type PersonIdentity = { sharesName?: boolean; email?: string; profileImageUrl?: string };

/**
 * The e-mail address as a line under a name, breaking before the @ where its place is too narrow. Says so where
 * somebody shares their name but has none; undefined where there is nothing to say, so that callers can fall back.
 */
export function addressLine(person?: PersonIdentity | null) {
  const address = person?.email ?? (person?.sharesName ? 'No e-mail address' : undefined);
  return (
    address && (
      <span className="person-address">
        {address.split(/(?=@)/).map((part, index) => (
          <Fragment key={part}>
            {index > 0 && <wbr />}
            {part}
          </Fragment>
        ))}
      </span>
    )
  );
}

/** A name with what tells it apart from the same name. */
export type NamedPerson = PersonIdentity & { displayName: string };

/** A chosen person as forms keep them: only the id is sent, the rest shows who it is. */
export type PersonChoice = NamedPerson & { id: string };

export const namedPerson = (person: Person): NamedPerson => ({
  displayName: `${person.firstName} ${person.lastName}`.trim(),
  sharesName: person.sharesName,
  email: person.email ?? undefined,
  profileImageUrl: person.profileImage?.downloadUrl,
});

/** One line of text for a person; a shared name carries the address. */
export const personLabel = (person: NamedPerson) =>
  person.sharesName ? `${person.displayName} · ${person.email ?? 'no e-mail address'}` : person.displayName;
