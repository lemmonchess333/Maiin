const NUMBER = new Intl.NumberFormat("en-GB");

/** "2,122", the same on the server and in any visitor's browser. */
export function grouped(n: number): string {
  return NUMBER.format(n);
}
