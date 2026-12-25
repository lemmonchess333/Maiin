/**
 * Easier today (PROGRAM-ADAPT-01) — a user-controlled reduced execution
 * of an existing programme day.
 *
 * The retention gap this closes: on a rough day the choice was the full
 * prescription or nothing. "Easier today" is a ONE-SESSION execution
 * option in the pre-session chooser: same exercises, same order, one
 * set less per lift, deload-policy loads — and it never touches the
 * stored programme, progression state or future weeks. The session that
 * happened is saved truthfully; the plan the user returns to tomorrow
 * is exactly the plan they left.
 *
 * Policy (deliberately conservative — no fake AI readiness):
 *   1. Exercise identity and ORDER are preserved — nothing is dropped,
 *      substituted or reordered. An easier day is the same session,
 *      lighter.
 *   2. Every exercise loses ONE set, floored at
 *      {@link EASIER_PRIMARY_MIN_SETS} for primaries/compounds
 *      (`isAccessory !== true` — the undefined-legacy rule matches
 *      expressSession: ambiguity protects) and
 *      {@link EASIER_ACCESSORY_MIN_SETS} for accessories.
 *   3. Non-zero suggested loads come down to 85%, on the weights the
 *      lift's equipment comes in, and a barbell lift never under the bar
 *      ({@link easierWeight}). Bodyweight/uncalibrated zero loads stay 0 —
 *      the set reduction is the whole signal.
 *   4. Recommendation ({@link easierTodayRecommendation}) is pure and
 *      deterministic, and fires for one reason only: a hard run
 *      yesterday before a session that loads the same legs (Lift4 (3)).
 *      Full Plan remains the primary choice and is never
 *      auto-overridden.
 *
 * Privacy: the reason stays on this device — the only persisted trace of
 * an easier session is
 * `sessionVariant: "easier_today"` on the PRIVATE workout record
 * (users/{uid}/workouts). Nothing variant- or reason-shaped enters
 * social posts, notifications or analytics events.
 */

import { getExerciseById, isBodyweightExerciseId } from "@/lib/exercises";
import type { ProgramExercise, WorkoutDay } from "./programTypes";
import { estimateSessionMinutes, type ExpressPlan } from "./expressSession";
import { loadGridFor } from "./loadSteps";
import type { RestContext } from "./restTime";
import { barWeight } from "./warmupRamp";
import type { LiftUnit } from "@/lib/liftLoad";
import type { RaceLiftWeek } from "./weekPrescription";

/** A primary/compound never goes below 2 sets on an easier day. */
export const EASIER_PRIMARY_MIN_SETS = 2;
/** An accessory never goes below 1 set (it is never dropped). */
export const EASIER_ACCESSORY_MIN_SETS = 1;

/** An easier session lifts this share of each planned weight. */
export const EASIER_LOAD_SHARE = 0.85;

/**
 * An easier session's weight: 85% of the plan's, to the nearest weight the
 * lift's equipment comes in (`loadGridFor`: the rack's dumbbells, the next
 * bell, a barbell's plates, small ones for someone who has them), and a
 * barbell lift never under the bar, unless the plan's own weight already
 * is. Zero stays zero, and a loaded non-bodyweight lift never drops to zero.
 * A lighter week keeps its weights (`applyDeload`), so this is the easier
 * session's alone.
 */
export function easierWeight(
  ex: Pick<ProgramExercise, "exerciseId" | "weight">,
  smallPlates: boolean,
  /** The lifter's kit (Lift18, `settings.loadUnit`). */
  unit: LiftUnit = "kg"
): number {
  if (!(ex.weight > 0)) return ex.weight;
  const grid = loadGridFor(ex.exerciseId, smallPlates, unit);
  const easier = grid.nearest(ex.weight * EASIER_LOAD_SHARE);
  if (getExerciseById(ex.exerciseId)?.equipment === "Barbell") {
    return Math.max(easier, Math.min(ex.weight, barWeight(unit)));
  }
  if (easier <= 1e-6) {
    return isBodyweightExerciseId(ex.exerciseId)
      ? 0
      : Math.min(ex.weight, grid.above(0));
  }
  return easier;
}

export interface EasierAdjustments {
  /** Exercises whose sets were reduced (floors can make this a no-op). */
  setsReduced: number;
  /** Exercises whose non-zero load was lowered. */
  loadsReduced: number;
}

export interface EasierPlan extends Omit<ExpressPlan, "trim"> {
  variant: "easier_today";
  adjustments: EasierAdjustments;
}

/**
 * Build the easier execution clone of a programme day. Pure +
 * deterministic; the input day is never mutated — the caller feeds the
 * clone into the live session exactly like an Express plan.
 */
export function buildEasierSession(
  day: WorkoutDay,
  /** Prices the estimate as the session's timer will rest. */
  rest: RestContext = {},
  /** The plan's "I have small plates" (`settings.smallPlates`) and kit
   *  (`settings.loadUnit`). */
  options: { smallPlates?: boolean; loadUnit?: LiftUnit } = {}
): EasierPlan {
  const adjustments: EasierAdjustments = { setsReduced: 0, loadsReduced: 0 };
  const exercises: ProgramExercise[] = day.exercises.map((ex) => {
    const floor =
      ex.isAccessory === true
        ? EASIER_ACCESSORY_MIN_SETS
        : EASIER_PRIMARY_MIN_SETS;
    const sets = Math.max(floor, ex.sets - 1);
    const weight = easierWeight(
      ex,
      options.smallPlates === true,
      options.loadUnit ?? "kg"
    );
    if (sets !== ex.sets) adjustments.setsReduced += 1;
    if (weight !== ex.weight) adjustments.loadsReduced += 1;
    return { ...ex, sets, weight };
  });
  return {
    variant: "easier_today",
    exercises,
    estimatedMinutes: estimateSessionMinutes(exercises, rest),
    adjustments,
  };
}

/** Chooser copy for what the easier plan actually does — factual. */
export function summarizeEasier(plan: EasierPlan): string {
  const parts: string[] = [];
  if (plan.adjustments.setsReduced > 0) parts.push("one set less per lift");
  if (plan.adjustments.loadsReduced > 0) parts.push("lighter loads");
  return parts.length > 0 ? parts.join(", ") : "same session, no changes";
}

// ── Recommendation ───────────────────────────────────────────────

export interface EasierTodaySignals {
  /** Yesterday held a demanding run (shared isHardRun predicate). */
  hardRunYesterday: boolean;
  /** Today's session loads the lower body (knee/hip-dominant work). */
  lowerBodyDay: boolean;
}

export interface EasierTodayRecommendation {
  recommended: boolean;
  /** ONE factual reason — never a readiness percentage. Null when not
   *  recommended. */
  reason: string | null;
}

/**
 * Whether to mark "Easier today" as Recommended: only after a hard run
 * yesterday, before a session that loads the same legs (Lift4 (3)). The
 * one reason the app knows rather than guesses; muscle soreness from a
 * calendar and the weekly performance score are guesses, and the person
 * can always pick the easier session themselves. Pure + deterministic,
 * and never a readiness score.
 */
export function easierTodayRecommendation(
  s: EasierTodaySignals
): EasierTodayRecommendation {
  if (s.hardRunYesterday && s.lowerBodyDay) {
    return {
      recommended: true,
      reason: "hard run yesterday, and this session loads the same legs",
    };
  }
  return { recommended: false, reason: null };
}

/**
 * Whether a race already has the week's lifting light: its taper, race week
 * and the week after. No screen then offers an easier session on top (Train's
 * row, Home's line above Start); it stays in Train's menu, for the person to
 * pick.
 */
export function raceHasWeekLighter(
  raceWeek: RaceLiftWeek | undefined
): boolean {
  return raceWeek === "taper" || raceWeek === "race" || raceWeek === "after";
}

// ── Signal derivation helpers (pure — Program.tsx supplies the data) ──

/** Whether a lift loads the legs: knee- or hip-dominant. (The saved-doc
 *  `/leg|lower/` category test elsewhere never matched these values — key
 *  off movementCategory directly.) */
export function loadsTheLegs(
  ex: Pick<ProgramExercise, "movementCategory">
): boolean {
  return (
    ex.movementCategory === "knee_dominant" ||
    ex.movementCategory === "hip_dominant"
  );
}

/** A day "loads the lower body" when any of its lifts does. */
export function isLowerBodyDay(day: Pick<WorkoutDay, "exercises">): boolean {
  return day.exercises.some(loadsTheLegs);
}

/* ================================
   LIGHTER-DAY SWAP (backlog #1, Helms H1)
================================ */

export interface LighterDaySwap {
  /** Index into programState.workouts to launch instead of today. */
  index: number;
  day: WorkoutDay;
  /** Estimated minutes of the lighter day. */
  minutes: number;
  /** Estimated minutes of today's day, for the one-line copy. */
  todayMinutes: number;
}

/**
 * Flexible session choice (training-book backlog #1 / Helms H1). The
 * evidence (McNamara & Stearne 2010) is for swapping in a session already
 * planned this week — not only scaling today's down. Lifts are
 * split-ordered (ADR-0002), so the swap is just launching a different
 * uncompleted day index: nothing is rewritten, today's day stays in the
 * week, and completion marks the day that was actually done.
 *
 * Presentation policy: quietly visible — one row in the pre-session
 * chooser ("Not feeling it? <Day> is lighter"), shown ONLY when a
 * meaningfully lighter alternative exists. Pure and deterministic.
 */
export function pickLighterDay(
  days: readonly WorkoutDay[],
  todayIndex: number,
  rest: RestContext = {}
): LighterDaySwap | null {
  const today = days[todayIndex];
  if (!today) return null;
  const todayMinutes = estimateSessionMinutes(today.exercises, rest);
  let best: LighterDaySwap | null = null;
  days.forEach((day, index) => {
    if (index === todayIndex || day.completed) return;
    if (!day.exercises || day.exercises.length === 0) return;
    const minutes = estimateSessionMinutes(day.exercises, rest);
    // "Meaningfully lighter": at least 15% fewer estimated minutes.
    // Marginal differences would make the option noise, not relief.
    if (minutes >= todayMinutes * 0.85) return;
    if (!best || minutes < best.minutes) {
      best = { index, day, minutes, todayMinutes };
    }
  });
  return best;
}
