/**
 * What Home last had for the widgets, kept in memory for Settings >
 * Widgets, which draws them from the person's own day. The snapshot itself
 * goes to the phone's App Group and cannot be read back, and the web never
 * writes one; Home has the same figures in both places.
 *
 * Only a reference is held, and only for the account it was made for:
 * someone else signing in on this phone is never shown it.
 */
import type { HomeWidgetInput } from "@/lib/homeWidgetSnapshot";

type Input = Omit<HomeWidgetInput, "nowMs">;

let last: Input | null = null;

export function rememberWidgetInput(input: Input): void {
  last = input;
}

/** Home's last figures for this account, on this day. */
export function widgetInputFor(
  uid: string | null,
  todayKey: string
): Input | null {
  return last && last.uid === uid && last.todayKey === todayKey ? last : null;
}
