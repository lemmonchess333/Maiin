/**
 * The scan button's behaviour for the account's plan.
 *
 * The button opens the scanner in both states. `locked` is true when the
 * plan has no AI (a free account), and the scanner reads it: a locked
 * account lands on Barcode, which is free (F2b in the plan file), and the
 * photo tabs show the Pro offer instead of a shutter. Routing a locked tap
 * straight to the paywall left free accounts with no way to scan a barcode
 * at all. A Pro account that has used the day's reads is not locked: an
 * offer to buy the plan it is on would be wrong, and the scanner says when
 * the reads come back.
 */
export function useScanButtonOverrides(
  isPro: boolean,
  onScan: (origin?: DOMRect) => void
): { onClick: (origin?: DOMRect) => void; locked: boolean } {
  return { onClick: onScan, locked: !isPro };
}
