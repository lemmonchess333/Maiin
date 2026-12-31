/**
 * A number typed into a box that takes decimals (a distance, a weight, a
 * food's figures), with either decimal mark.
 *
 * The iPhone's decimal keypad shows the mark of the phone's region, so in
 * Germany, France or Spain it has a comma and no point. A
 * `type="number"` box can't be left to read it: WebKit goes by the phone's
 * language there, and with the phone in English it drops the comma, so
 * 72,5 is left as 725. Those boxes are `type="text"` with
 * `inputMode="decimal"`, and read here.
 */

/** The text with its decimal comma as a point, for a caller whose own rule
 *  says what a number is. */
export function decimalPoint(text: string): string {
  return text.trim().replace(",", ".");
}

/** The number in a box ("72.5", "72,5", "72,", ",5"), or null: a sign, a
 *  second mark or a word is not one. A comma is always the decimal mark,
 *  never a thousands one: "1,000" reads as 1. */
export function readDecimal(text: string): number | null {
  const typed = decimalPoint(text);
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(typed)) return null;
  const number = Number(typed);
  return Number.isFinite(number) ? number : null;
}

/** Whether a box has no figure in it yet: nothing, or a mark with its digits
 *  still to come (","). */
export function isBlankDecimal(text: string): boolean {
  return !/\d/.test(text);
}

/** Whether a box may hold this while a number is being typed: digits and
 *  one decimal mark at most, which a `type="number"` box saw to itself. */
export function isDecimalTyping(text: string): boolean {
  return /^\d*[.,]?\d*$/.test(text);
}

/** Whether the last key was the decimal mark ("5,"): its digits are still to
 *  come, so it is too soon to say the number is wrong. */
export function awaitsDecimals(text: string): boolean {
  return /^\d*[.,]$/.test(text.trim());
}
