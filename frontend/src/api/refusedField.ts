/**
 * The request field the server refused, as a dotted path such as "endsOn" or "items.0.link". Service checks send it as
 * `details.reason` of a `validation_failed` error, contract checks as `details.field` of an `invalid_request` error.
 */
export function refusedFieldOf(envelope: { code?: string; details?: unknown } | undefined): string | undefined {
  const details = envelope?.details;
  if (typeof details !== 'object' || details === null) return undefined;
  const candidate =
    envelope?.code === 'validation_failed'
      ? (details as { reason?: unknown }).reason
      : envelope?.code === 'invalid_request'
        ? (details as { field?: unknown }).field
        : undefined;
  return typeof candidate === 'string' && FIELD_PATH.test(candidate) ? candidate : undefined;
}

const FIELD_PATH = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/;

/** "items.0.unitPrice" reads "item 1, unit price"; "endsOn" reads "ends on". */
export function fieldWords(path: string): string {
  const parts = path.split('.');
  const words: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    const next = parts[i + 1];
    if (next !== undefined && /^\d+$/.test(next)) {
      words.push(`${singular(spaced(part))} ${Number(next) + 1}`);
      i += 1;
    } else if (!/^\d+$/.test(part)) {
      words.push(spaced(part));
    }
  }
  return words.join(', ');
}

function spaced(name: string): string {
  return name
    .replace(/Id$/, '')
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .trim();
}

function singular(word: string): string {
  return word.endsWith('ies') ? `${word.slice(0, -3)}y` : word.endsWith('s') ? word.slice(0, -1) : word;
}

/** The sentence for a refused field when the form has no wording of its own. */
export function refusedFieldText(path: string): string {
  const words = fieldWords(path);
  return `“${words.charAt(0).toUpperCase()}${words.slice(1)}” was not accepted. Check this field.`;
}
