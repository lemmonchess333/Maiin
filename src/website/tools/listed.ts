/** "25, 5 and 1.25". `home/facts.ts` has the same, with the whole of Home's
 *  week behind it. */
export const listed = (items: readonly number[]): string =>
  items.length < 2
    ? String(items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${String(items.at(-1))}`;
