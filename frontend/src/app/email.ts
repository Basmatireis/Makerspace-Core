// One @, a local part without spaces or doubled/edge dots, and a domain of dot-separated labels ending in a top-level
// domain of at least two letters. The server decides in the end; this only catches typos before a code is requested.
const localPart = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const domainLabel = /^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const topLevelDomain = /^[A-Za-z]{2,63}$/;

/** Whether a trimmed address looks like one a mail can be sent to, such as name@example.org. */
export function isEmailAddress(value: string): boolean {
  const address = value.trim();
  if (address.length > 254) return false;
  const at = address.lastIndexOf('@');
  if (at <= 0 || address.indexOf('@') !== at) return false;
  const local = address.slice(0, at);
  const labels = address.slice(at + 1).split('.');
  if (local.length > 64 || !localPart.test(local) || labels.length < 2) return false;
  const tld = labels[labels.length - 1];
  return labels.every((label) => domainLabel.test(label)) && topLevelDomain.test(tld);
}
