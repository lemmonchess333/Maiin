/**
 * Programme-surface analytics — thin event-tracking shim.
 *
 * Same pattern as foodAnalytics.ts / paywallAnalytics.ts: no provider is
 * wired today, so call sites emit structured events from day one through the
 * no-op-safe analyticsClient; when a provider lands, only the client changes.
 *
 * First event set: the Adjust-this-week sheet (Run13 lock acceptance —
 * "records anonymized event metadata for selection, preview, apply, cancel").
 * Its cancel is no longer sent (D2). "Something hurts", "I'm ill" and "Better"
 * send nothing, so with an event for every other close, an open with nothing
 * after it said one of them had been answered. A sheet closed with nothing
 * changed now reads the same.
 */
import { emit } from "./analyticsClient";

export type ProgramEvent =
  | "adjust_week_opened"
  | "adjust_week_intent_selected"
  | "adjust_week_applied"
  // Run14 ease-week nudge (RUN-05): shown (with which signal fired),
  // applied (CTA → AdjustWeekSheet), or dismissed. Lets us tell later
  // whether nudges get acted on or waved away.
  | "ease_week_nudge_shown"
  | "ease_week_nudge_applied"
  | "ease_week_nudge_dismissed";

export interface ProgramEventMetadata {
  /** adjust_week_intent_selected/applied: which intent chip. "Something
   *  hurts", "I'm ill" and "Better" (D2) are health details and send no
   *  event at all: one of their own, however it was named, would say it. */
  intent?: "crowded" | "easier";
  /** adjust_week_applied: which mutation ran. `easier_week_undone` is the
   *  8s toast undo, tracked as its own action so a high undo rate reads
   *  as "the suggestion was wrong" instead of being indistinguishable
   *  from the applied count it would otherwise inflate. */
  action?:
    | "easier_week"
    | "easier_week_undone"
    | "crowded_week"
    | "crowded_week_undone";
  /** adjust_week_applied (easier_week, crowded_week): number of runs
   *  swapped or taken out. */
  swapCount?: number;
  /** adjust_week_opened: which entry point. */
  source?: "cockpit";
  /** ease_week_nudge_shown: A6, which nudge signal fired (user-authored vs
   *  measured). Not the evidence behind it: how many sessions were rated
   *  harder, missed their pace or ran short is a training figure and stays
   *  out of analytics (`analyticsHealthFigures.test.ts`). */
  trigger?:
    | "harder_ratings"
    | "pace_misses"
    | "short_sessions"
    | "stopped_early"
    | null;
}

export function track(
  event: ProgramEvent,
  metadata: ProgramEventMetadata = {}
): void {
  emit("program", event, metadata as Record<string, unknown>);
}
