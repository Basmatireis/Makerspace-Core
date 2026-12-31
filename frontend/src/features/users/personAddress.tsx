import { Fragment } from 'react';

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
