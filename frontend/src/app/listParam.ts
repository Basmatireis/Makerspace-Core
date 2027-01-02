/** Several values in one address parameter; names may hold commas themselves. */
export const writeList = (values: readonly string[]) => values.map(encodeURIComponent).join(',');
export function readList(value: string | null | undefined): string[] {
  return (value ?? '')
    .split(',')
    .filter(Boolean)
    .map((item) => {
      try {
        return decodeURIComponent(item);
      } catch {
        return item; // typed by hand
      }
    });
}
