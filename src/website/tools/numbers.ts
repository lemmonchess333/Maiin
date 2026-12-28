/** What a visitor typed as a number, or null: "82.5", "82,5" and "82" read;
 *  "", "8x" and "-4" do not. */
export function readNumber(text: string): number | null {
  const plain = text.trim().replace(",", ".");
  return /^\d+(\.\d*)?$|^\.\d+$/.test(plain) ? Number(plain) : null;
}

export const within = (n: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, n));

/** The next multiple of `step` above or below `now`, inside the limits: 81
 *  goes up to 82.5 and down to 80 in steps of 2.5. */
export function stepped(
  now: number,
  direction: -1 | 1,
  step: number,
  min: number,
  max: number
): number {
  const places = now / step;
  const next =
    direction === 1
      ? Math.floor(places + 1e-9) + 1
      : Math.ceil(places - 1e-9) - 1;
  return within(Math.round(next * step * 1000) / 1000, min, max);
}

/** A figure as it is typed: at most `decimals` places, no trailing zeros. */
export const asTyped = (n: number, decimals = 2): string =>
  String(Number(n.toFixed(decimals)));
