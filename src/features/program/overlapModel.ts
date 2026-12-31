/**
 * Overlap-aware scheduling (training-book backlog #10 — D1 + M6 + H6).
 *
 * Helms supplies the concept: "the body does not 'think' of movements as
 * specific to muscle groups… training squats three times a week and
 * deadlifts three times a week wouldn't be ideal for 90% of people because
 * of the overlap." Tropos's fractional volume model IS an overlap model
 * (primary 1.0, secondary 0.5) — the gap was that overlap informed volume
 * TOTALS but never SCHEDULING, so nothing stopped the generator putting the
 * same expensive pattern in every session.
 *
 * Measured on main before writing this, rather than trusting the finding:
 *
 *   1d full_body   1/1 day   Deadlift(acc)
 *   2d upper_lower 1/2 days  Deadlift(main)
 *   3d full_body   3/3 days  Deadlift(acc) + Deadlift ×2 (main)   ← the defect
 *   4d upper_lower 2/4 days  …one day carries Deadlift AND an RDL
 *   5d ppl_ul      2/5 days  fine
 *   6d ppl_x2      2/6 days  …one day carries Deadlift AND an RDL
 *
 * So D1's "every leg/full-body day" was overstated for upper/lower and PPL —
 * those sit at two hinge days, which is what Helms would endorse. Two real
 * problems remain, and one rule covers both: the 3-day full-body user is
 * prescribed the deadlift pattern three times a week (Helms's own example of
 * what not to do, and on the heavy day it lands next to a squat), and the
 * 4/6-day builds stack a deadlift and an RDL in one session.
 *
 * Only `hip_dominant` is listed as expensive, deliberately. Every powerlifting
 * source in the review flags the heavy hinge specifically — Lilliebridge
 * ("pulling for reps burnt out my lower back"), Little, Beck — and Meadows
 * arrives at the same place from bodybuilding (M6: separate legs and back to
 * protect the lower back).
 *
 * CORRECTED 2026-07-28. This comment used to continue: "Squat frequency is NOT
 * capped: 3×/week squatting in a 3-day full body is deliberate, advertised to
 * the user by `splitRationale`." That reasoning was WRONG and it shipped a bad
 * programme — a default 3-day user was prescribed Barbell Squat three times a
 * week, which is Helms's literal counter-example. The error was conflating
 * MUSCLE frequency with LIFT frequency: `splitRationale` promises "every muscle
 * 3× a week", and quads trained 3×/week via squat + leg press + split squat
 * delivers that without repeating the barbell lift. `capRepeatedLifts` below
 * enforces the lift-level cap; the pattern-level caps here are about systemic
 * cost and remain a separate concern.
 *
 * Green dissents from the whole premise (pulls weekly, no deloads), which is
 * why the caps bias a default rather than forbidding a frequency — twice a
 * week is still frequent.
 *
 * Presentation policy: INVISIBLE — a different exercise is simply scheduled.
 */

import type {
  MovementCategory,
  ProgramExercise,
  WorkoutDay,
} from "./programTypes";
import { weekPosition } from "@/lib/dateHelpers";
import { weeklyVolumeByMuscle, type CanonicalMuscle } from "./volumeModel";
import {
  exerciseBank,
  exerciseDisplayName,
  rescaleForSwap,
} from "./variationBank";
import { allowsComplexity, type Experience } from "./experienceModel";
import { longRunDaysOf } from "./runPlacement";
import { legSets } from "./legSets";

/** Patterns whose systemic cost is capped independently of muscle volume. */
export const EXPENSIVE_PATTERNS: ReadonlySet<MovementCategory> = new Set([
  "hip_dominant",
] as MovementCategory[]);

/** Two hinge sessions a week — frequent, but not Helms's counter-example. */
export const MAX_EXPENSIVE_SESSIONS_PER_WEEK = 2;
/** One heavy hinge per session; a deadlift AND an RDL is a lot of lower back. */
export const MAX_EXPENSIVE_SLOTS_PER_SESSION = 1;

export interface Exposure {
  dayIndex: number;
  exIndex: number;
  isAccessory: boolean;
}

/**
 * Hinge variations that do NOT load the spine the way a barbell pull does,
 * most back-sparing first. Excluded from the expensive-pattern count, and used
 * as the same-category replacement when a slot exceeds a cap.
 *
 * The seated leg curl carries no spinal load at all and is the only
 * hamstring-PRIMARY entry in the bank; the hip thrust is the compound of the
 * pair, so a demoted MAIN takes the hip thrust and a demoted ACCESSORY takes
 * the leg curl.
 */
const BACK_SPARING_HINGES: readonly string[] = [
  "seated-leg-curl",
  "hip-thrust",
  "glute-bridge",
];

/**
 * Preference order for a demoted slot, by the role it plays.
 *
 * Two explicit lists rather than one list reversed. The reversal worked while
 * there were exactly two entries and quietly became wrong at three: it handed
 * a demoted MAIN the bodyweight glute bridge ahead of the loaded hip thrust.
 *
 * An ACCESSORY wants the least systemic cost, so the isolation leads. A MAIN
 * is still the session's anchor and wants a loaded compound, so the hip thrust
 * leads and the isolation is last resort. The glute bridge sits mid-list in
 * both: it is here for EQUIPMENT coverage (the only bodyweight hinge, so a
 * home/minimal user can always reach one), not because it is the best
 * demotion target.
 */
const DEMOTION_ORDER: Record<"main" | "accessory", readonly string[]> = {
  accessory: ["seated-leg-curl", "hip-thrust", "glute-bridge"],
  main: ["hip-thrust", "glute-bridge", "seated-leg-curl"],
};

function isExpensive(ex: ProgramExercise): boolean {
  // The cap is about LOWER-BACK cost, not about the hip pattern. A hip thrust
  // is a hip_dominant movement that no source in the review warns about —
  // Lilliebridge's "pulling for reps burnt out my lower back" and Meadows's
  // "keep lower back from getting too beat up" are both about spinal loading.
  // Counting it would make the cap fire on a day that isn't actually costly.
  if (BACK_SPARING_HINGES.includes(ex.exerciseId)) return false;
  return EXPENSIVE_PATTERNS.has(ex.movementCategory);
}

export function expensiveExposures(workouts: WorkoutDay[]): Exposure[] {
  const out: Exposure[] = [];
  workouts.forEach((day, dayIndex) =>
    day.exercises.forEach((ex, exIndex) => {
      if (isExpensive(ex)) {
        out.push({ dayIndex, exIndex, isAccessory: ex.isAccessory === true });
      }
    })
  );
  return out;
}

/**
 * Which expensive-pattern slots exceed the caps and should be re-pointed.
 *
 * Priority when something has to give — mains outrank accessories (a main is
 * the progression anchor and the session's reason for existing), then the
 * earlier slot and the earlier day win. Fully deterministic: the same week in
 * gives the same surplus out, so a regenerate can't churn the programme.
 */
export function surplusExposures(workouts: WorkoutDay[]): Exposure[] {
  const all = expensiveExposures(workouts);
  const surplus: Exposure[] = [];

  // 1. Per-session cap — keep the highest-priority slot in each day.
  const keptPerDay = new Map<number, Exposure>();
  for (const e of all) {
    const held = keptPerDay.get(e.dayIndex);
    if (!held) {
      keptPerDay.set(e.dayIndex, e);
      continue;
    }
    const better =
      held.isAccessory && !e.isAccessory
        ? e
        : !held.isAccessory && e.isAccessory
          ? held
          : held.exIndex <= e.exIndex
            ? held
            : e;
    keptPerDay.set(e.dayIndex, better);
    surplus.push(better === held ? e : held);
  }
  void MAX_EXPENSIVE_SLOTS_PER_SESSION; // the cap this loop enforces

  // 2. Per-week cap — mains first, then earliest day.
  const days = [...keptPerDay.values()].sort((a, b) => {
    if (a.isAccessory !== b.isAccessory) return a.isAccessory ? 1 : -1;
    return a.dayIndex - b.dayIndex;
  });
  surplus.push(...days.slice(MAX_EXPENSIVE_SESSIONS_PER_WEEK));

  return surplus.sort((a, b) =>
    a.dayIndex === b.dayIndex ? a.exIndex - b.exIndex : a.dayIndex - b.dayIndex
  );
}

/* ================================
   VARIETY — the same LIFT, repeated across the week
================================ */

/**
 * How many times one exercise may appear in a week.
 *
 * TWO, not one, and not three. Both source claims point here and they only
 * look contradictory:
 *
 * - Nippard (N5): "changing exercises from week to week is more likely to
 *   flatten out the progression curve." Repetition is the progression
 *   mechanism, so a cap of 1 would be actively harmful.
 * - Helms (H6): "training squats three times a week and deadlifts three times
 *   a week wouldn't be ideal for 90% of people because of the overlap."
 *
 * The trap — which backlog #10 fell into and this fixes — is reading Helms's
 * claim as being about the MUSCLE. It is about the LIFT. #10's rationale
 * declined to cap squats because `splitRationale` promises the user "every
 * muscle 3× a week", and concluded squat×3 was therefore deliberate. But
 * quads trained 3×/week via squat + leg press + split squat satisfies the
 * frequency argument completely while satisfying Helms's objection too. The
 * frequency benefit never required the same barbell lift.
 *
 * Measured before the fix: a 3-day full body prescribed Barbell Squat ×3 and
 * a 4-day upper/lower prescribed Barbell Curl ×3, on EVERY goal — the two
 * most common configurations in the app.
 */
export const MAX_WEEKLY_LIFT_EXPOSURES = 2;

/**
 * Re-point the surplus exposures of any over-used lift to a different
 * variation in the SAME movement category.
 *
 * Muscle frequency is untouched — only which variation fills the slot
 * changes — so the split's frequency promise still holds. Slots keep their
 * position, their sets/reps and their accessory role; only `exerciseId` and
 * `name` move, which is what keeps the positional accessory carry safe.
 *
 * Which slots keep the original: mains before accessories (the main is the
 * progression anchor and usually the lift the day is named for), then
 * earliest day, then earliest slot. Fully deterministic — a regenerate must
 * not churn the programme (the lesson of #11 and #17).
 *
 * The injury and equipment filters run after this and keep the cap in their
 * own pickers, in the same order (`matchTemplate.ts`): this picker knows
 * nothing of the person's kit or injuries, so running it after them would
 * hand back lifts they can't do.
 */
export function capRepeatedLifts(
  workouts: WorkoutDay[],
  experience?: Experience,
  replace?: (ex: ProgramExercise, to: { id: string }) => ProgramExercise
): WorkoutDay[] {
  const slots: Array<{ d: number; e: number; ex: ProgramExercise }> = [];
  workouts.forEach((day, d) =>
    day.exercises.forEach((ex, e) => slots.push({ d, e, ex }))
  );

  const exposures = new Map<string, typeof slots>();
  for (const s of slots) {
    const list = exposures.get(s.ex.exerciseId);
    if (list) list.push(s);
    else exposures.set(s.ex.exerciseId, [s]);
  }

  const over = [...exposures.entries()].filter(
    ([, list]) => list.length > MAX_WEEKLY_LIFT_EXPOSURES
  );
  if (over.length === 0) return workouts;

  const out = workouts.map((day) => ({
    ...day,
    exercises: [...day.exercises],
  }));
  // Track weekly usage so a replacement can't itself become over-used.
  const usage = new Map<string, number>();
  for (const [id, list] of exposures) usage.set(id, list.length);

  for (const [id, list] of over) {
    const ranked = [...list].sort((a, b) => {
      const aMain = a.ex.isAccessory !== true;
      const bMain = b.ex.isAccessory !== true;
      if (aMain !== bMain) return aMain ? -1 : 1;
      return a.d === b.d ? a.e - b.e : a.d - b.d;
    });
    for (const s of ranked.slice(MAX_WEEKLY_LIFT_EXPOSURES)) {
      const day = out[s.d];
      const inDay = new Set(day.exercises.map((x) => x.exerciseId));
      const options = exerciseBank[s.ex.movementCategory] ?? [];
      const pick = options.find(
        (o) =>
          o.id !== id &&
          !inDay.has(o.id) &&
          (usage.get(o.id) ?? 0) < MAX_WEEKLY_LIFT_EXPOSURES &&
          // Every identity-changing pass has to respect the level gate, not
          // just the one that owns it — otherwise this pass quietly hands a
          // beginner the Front Squat the gate just took away.
          allowsComplexity(experience, o.complexity)
      );
      if (!pick) continue; // category exhausted — leave it rather than duplicate
      const weight = rescaleForSwap(
        s.ex.weight ?? 0,
        s.ex.exerciseId,
        pick.id,
        s.ex.movementCategory
      );
      day.exercises[s.e] = replace
        ? replace(s.ex, pick)
        : {
            ...s.ex,
            exerciseId: pick.id,
            name: exerciseDisplayName(pick.id),
            weight,
            lastSuccessfulWeight: weight,
            lastAttemptedWeight: weight,
            consecutiveFailures: 0,
            plateauCount: 0,
            performanceHistory: [],
            lastPerformance: null,
          };
      usage.set(id, (usage.get(id) ?? 1) - 1);
      usage.set(pick.id, (usage.get(pick.id) ?? 0) + 1);
    }
  }
  return out;
}

/* ================================
   ADJACENCY (M6) — needs the week's SHAPE, not date-pinned lifts
================================ */

/**
 * Which adjacent session-pairs land on back-to-back CALENDAR days.
 *
 * `workouts[i]` is the i-th lift session of the week, not a weekday — lifts
 * are split-ordered by ADR-0002 and that is deliberate: pinning them to
 * weekdays would mark a Tuesday-instead-of-Monday session as "missed Monday"
 * and drop its volume, punishing exactly the light-trainer and
 * lapsed-and-returning segments. Adjacency does NOT need pinning, though. It
 * only needs to know the SHAPE of the week — whether the planned lift days
 * are consecutive — which `profile.weekSchedule` already carries and the
 * generator simply never received.
 *
 * Returns one flag per within-week adjacent pair (length = sessions − 1).
 * The seam that closes the week — its last lift day to next week's first —
 * is handled separately by `weekWrapsBackToBack`; those sessions are one
 * calendar day apart even though their positions sit at opposite ends.
 *
 * Ordering is by `weekPosition`, NOT by `Date.getDay()`. The two agree only
 * under a Sunday anchor, and `WEEK_STARTS_ON` is Monday: a Sunday lift is
 * `getDay() === 0` and yet the week's LAST session. Sorting on `getDay()`
 * put it first, so for any schedule containing Sunday every flag described
 * a different pair than the one `orderForAdjacency` goes on to penalise,
 * and the closing seam was measured across the wrong pair of days. Every
 * Sunday-free schedule is unaffected, which is why it kept passing.
 */
export function backToBackPairs(
  schedule: ReadonlyArray<{ day: number; type: string }> | undefined | null,
  sessionCount: number
): boolean[] {
  if (sessionCount <= 1) return [];
  if (!schedule || schedule.length === 0) {
    // No schedule known — assume nothing. Assuming back-to-back would apply a
    // reorder to users it cannot possibly help.
    return Array.from({ length: sessionCount - 1 }, () => false);
  }
  const liftDays = [...schedule]
    .filter((d) => d.type === "lift" || d.type === "both")
    .map((d) => weekPosition(d.day))
    .sort((a, b) => a - b);
  return Array.from({ length: sessionCount - 1 }, (_, i) => {
    const a = liftDays[i];
    const b = liftDays[i + 1];
    return a != null && b != null && b - a === 1;
  });
}

/** Whether the final lift day and next week's first lift day are consecutive. */
export function weekWrapsBackToBack(
  schedule: ReadonlyArray<{ day: number; type: string }> | undefined | null,
  sessionCount: number
): boolean {
  if (!schedule || sessionCount <= 1) return false;
  const liftDays = [...schedule]
    .filter((day) => day.type === "lift" || day.type === "both")
    .map((day) => weekPosition(day.day))
    .sort((a, b) => a - b)
    .slice(0, sessionCount);
  if (liftDays.length < sessionCount) return false;
  return (liftDays[0] ?? 0) + 7 - (liftDays[liftDays.length - 1] ?? 0) === 1;
}

/**
 * Shared POSTERIOR-CHAIN load between two days — the thing M6 actually warns
 * about ("legs and back are separated to keep lower back from getting too
 * beat up"; "go easy on your lower back as you will be doing heavy legs the
 * next day").
 *
 * Deliberately not a general muscle-overlap score. A general score reorders
 * push/pull/legs out of its intended rotation to chase torso separation that
 * no source asks for; restricting to the posterior chain expresses the
 * source's claim and leaves the rotation alone.
 */
const POSTERIOR_CHAIN: ReadonlySet<CanonicalMuscle> = new Set([
  "Back",
  "Hamstrings",
  "Glutes",
] as CanonicalMuscle[]);

export function posteriorChainOverlap(a: WorkoutDay, b: WorkoutDay): number {
  const vec = (d: WorkoutDay) => {
    const m = new Map<CanonicalMuscle, number>();
    for (const v of weeklyVolumeByMuscle([d])) {
      if (POSTERIOR_CHAIN.has(v.muscle)) m.set(v.muscle, v.sets);
    }
    return m;
  };
  const va = vec(a);
  const vb = vec(b);
  let total = 0;
  for (const [muscle, sets] of va) total += Math.min(sets, vb.get(muscle) ?? 0);
  return total;
}

/**
 * What two sessions on consecutive days cost the order: the posterior chain
 * they share (M6), and the leg work stacked across the two days, the
 * smaller of the two sessions' leg sets. The second is what keeps a squat
 * day and a deadlift day apart: their shared posterior chain alone is
 * smaller than a quality run's eve, so a rollover that had to keep its
 * opening session first put them on Monday and Tuesday (Pgm9 STATUS: no
 * squat and deadlift days back to back). An upper day beside a lower one
 * stacks nothing, and full-body days stack the same in every order, so
 * neither moves for it. A Tropos heuristic, in the leg-set units the eves
 * are weighed in.
 */
function backToBackCost(
  a: WorkoutDay,
  b: WorkoutDay,
  legsA = legSets(a),
  legsB = legSets(b)
): number {
  return posteriorChainOverlap(a, b) + Math.min(legsA, legsB);
}

/**
 * Which sessions, by their place in the week's order, fall the day before a
 * long run (Lift13): none with no run day, or no lift the day before. The
 * long run's day is the run plans' own pick (`longRunDaysOf`); Sunday's lift
 * is the day before a Monday long run, as the week repeats. Run27 (19):
 * in a plan whose weekend holds an ultra's back-to-back runs, the day
 * before the back-to-back counts as the day before a long run.
 */
export function sessionsBeforeLongRuns(
  schedule: ReadonlyArray<{ day: number; type: string }> | undefined | null,
  sessionCount: number,
  backToBacks = false
): number[] {
  if (!schedule || schedule.length === 0) return [];
  const liftDays = [...schedule]
    .filter((d) => d.type === "lift" || d.type === "both")
    .map((d) => weekPosition(d.day))
    .sort((a, b) => a - b)
    .slice(0, sessionCount);
  return longRunDaysOf(schedule, backToBacks)
    .map((day) => liftDays.indexOf((weekPosition(day) + 6) % 7))
    .filter((at) => at >= 0);
}

/**
 * Which sessions, by their place in the week's order, fall the day before
 * one of the week's real quality runs (`plannedQualityRunDays`: the
 * scheduler's own tempo and interval days), leaving out any already counted
 * as the day before a long run, which keeps its full weight. None when the
 * week holds no quality run, or no lift the day before one.
 */
export function sessionsBeforeQualityRuns(
  schedule: ReadonlyArray<{ day: number; type: string }> | undefined | null,
  sessionCount: number,
  qualityRunDays: readonly number[] | undefined,
  backToBacks = false
): number[] {
  if (!schedule || schedule.length === 0) return [];
  if (!qualityRunDays || qualityRunDays.length === 0) return [];
  const longEves = new Set(
    sessionsBeforeLongRuns(schedule, sessionCount, backToBacks)
  );
  const liftDays = [...schedule]
    .filter((d) => d.type === "lift" || d.type === "both")
    .map((d) => weekPosition(d.day))
    .sort((a, b) => a - b)
    .slice(0, sessionCount);
  return [...new Set(qualityRunDays)]
    .map((day) => liftDays.indexOf((weekPosition(day) + 6) % 7))
    .filter((at) => at >= 0 && !longEves.has(at));
}

/**
 * Reorder the week so the sessions that land on BACK-TO-BACK days aren't the
 * two that load the same posterior chain hardest (M6), and so the session the
 * day before the long run is the one with the least leg work in it (Lift13).
 * With `backToBacks` (Run27 (19)), the day before an ultra's back-to-back
 * run is weighed the same way, so its weekend's Friday is not heavy legs
 * where the week has a lighter session to put there.
 *
 * Lift13: the default week can put a lift day the day before the long run
 * (two lift and four run days, three and three, four and two), and the order
 * the builders produce put a deadlift or Romanian deadlift there in every
 * goal, which "Why this session" then warns about (Lift4 (10)). The
 * evidence's convention is the long run 48 hours after heavy legs
 * (running-evidence, the long run's placement; Doma 2019). A new plan picks
 * the order with the fewest leg sets on that day; a plan the person has
 * keeps its order, and a clash they make themselves is the note, as Lift4
 * (10) locked.
 *
 * The day before one of the week's real quality runs (`qualityRunDays`,
 * read off the run plan's own sessions) is weighed the same way at half
 * weight, so where a lift day without leg work can go there, it does; the
 * long run keeps the full weight (a Tropos heuristic, from the same
 * day-after evidence: running-evidence finding 8, Doma 2013 and 2019).
 *
 * The same day as a demanding run costs the most, and a day after one
 * also counts. These are scheduling preferences in leg-set units, not
 * readiness estimates. A completed week only changes order when there is
 * a clash, and a tie always keeps the original order.
 *
 * It moves whole days, each with its own lifts and their history, so a
 * caller may apply it to a plan the person has: the rollover does, keeping
 * its opening session first (`pinFirst`), and setup does once each day is
 * sized (`rotationsOnly`, Eng1 call 9). (This said a caller must only apply
 * it with no plan to carry, from when the carry matched saved state by
 * position; it keys on day names now, and a reorder at the rollover moves
 * days, not slots. The tree's stale-claims fix 14.)
 */
export function orderForAdjacency(
  workouts: WorkoutDay[],
  schedule: ReadonlyArray<{ day: number; type: string }> | undefined | null,
  backToBacks = false,
  options?: {
    /** Keep the first session first: the rollover's opening session, the
     *  one not reached last week (Lift4 (11)). */
    pinFirst?: boolean;
    /** The weekdays of the week's real quality runs
     *  (`plannedQualityRunDays`); absent or empty, none is weighed. */
    qualityRunDays?: readonly number[];
    /** Actual long runs on rollover. An empty list is a week without one. */
    longRunDays?: readonly number[];
    /** The Sunday just gone. Only a saved effort carries into Monday. */
    hardRunOnSunday?: boolean;
    /** Keep a settled order unless a leg session conflicts with running. */
    onlyForRunClash?: boolean;
    /** Weigh only the rotations of the given order (Eng1 call 9): the week
     *  keeps the builders' sequence, Pull, Push, Legs and so on, and only
     *  which session opens it moves. */
    rotationsOnly?: boolean;
  }
): WorkoutDay[] {
  const n = workouts.length;
  if (n < 2 || n > 6) return workouts; // nothing to permute
  if (options?.pinFirst && n < 3) return workouts;
  // Under three sessions no seam is worth a reorder; the long run's eve is.
  const adjacency = n < 3 ? [] : backToBackPairs(schedule, n);
  const wrapAdjacent = n >= 3 && weekWrapsBackToBack(schedule, n);
  const longs = new Set(
    options?.longRunDays ?? longRunDaysOf(schedule ?? [], backToBacks)
  );
  const quality = new Set(options?.qualityRunDays);
  const demanding = (day: number) => longs.has(day) || quality.has(day);
  const liftDays = (schedule ?? [])
    .filter((d) => d.type === "lift" || d.type === "both")
    .map((d) => d.day)
    .sort((a, b) => weekPosition(a) - weekPosition(b))
    .slice(0, n);
  const pressure = liftDays.map((day) => {
    const next = (day + 1) % 7;
    const eve = longs.has(next) ? 1 : quality.has(next) ? 0.5 : 0;
    // The coming Sunday tells us nothing about the last one. Only an
    // actual hard effort on the previous Sunday affects Monday.
    const after =
      day === 1 ? options?.hardRunOnSunday : demanding((day + 6) % 7);
    return eve + (demanding(day) ? 1.5 : 0) + (after ? 0.5 : 0);
  });
  const nearRun = pressure.some(Boolean);
  if (
    !nearRun &&
    (options?.onlyForRunClash || (!adjacency.some(Boolean) && !wrapAdjacent))
  )
    return workouts;

  // Each session's leg sets and each pair's back-to-back cost, worked out
  // once: the search below scores up to 720 orders.
  const legsOf = workouts.map(legSets);
  if (
    options?.onlyForRunClash &&
    !pressure.some(
      (weight, i) =>
        weight > 0 && legsOf[i] > 0 && !(i === 0 && options.pinFirst)
    )
  )
    return workouts;
  const seams = new Map<number, number>();
  const seam = (a: number, b: number) => {
    const key = a * n + b;
    let c = seams.get(key);
    if (c === undefined) {
      c = backToBackCost(workouts[a], workouts[b], legsOf[a], legsOf[b]);
      seams.set(key, c);
    }
    return c;
  };
  const cost = (order: number[]) => {
    let total = 0;
    for (let i = 0; i < pressure.length; i++)
      total += legsOf[order[i]] * pressure[i];
    for (let i = 0; i + 1 < order.length; i += 1) {
      if (!adjacency[i]) continue; // only back-to-back seams are penalised
      total += seam(order[i], order[i + 1]);
    }
    if (wrapAdjacent) total += seam(order[order.length - 1], order[0]);
    return total;
  };

  const identity = workouts.map((_, i) => i);
  let best = identity;
  let bestCost = cost(identity);
  // Prefer the smallest change to a familiar split among equally safe
  // alternatives. No candidate may move a session just to break a tie.
  const displacement = (order: number[]) =>
    order.reduce((sum, index, i) => sum + Math.abs(index - i), 0);
  // n <= 6 in every split the engine emits, so exhaustive is 720 at worst.
  const permute = (rest: number[], acc: number[]) => {
    if (rest.length === 0) {
      const c = cost(acc);
      if (
        c < bestCost ||
        (c === bestCost &&
          best !== identity &&
          options?.onlyForRunClash &&
          displacement(acc) < displacement(best))
      ) {
        bestCost = c;
        best = acc;
      }
      return;
    }
    for (let i = 0; i < rest.length; i += 1) {
      permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, rest[i]]);
    }
  };
  if (options?.rotationsOnly) {
    for (let r = 1; r < n; r += 1) {
      const rotated = identity.map((_, i) => (i + r) % n);
      const c = cost(rotated);
      if (c < bestCost) {
        bestCost = c;
        best = rotated;
      }
    }
  } else if (options?.pinFirst) {
    permute(identity.slice(1), [identity[0]]);
  } else {
    permute(identity, []);
  }

  return best === identity ? workouts : best.map((i) => workouts[i]);
}

/**
 * The replacement for a slot that exceeds an expensive-pattern cap: a
 * back-sparing variation IN THE SAME CATEGORY. Null when the bank has nothing
 * suitable that isn't already in the day.
 *
 * CORRECTED 2026-07-28 — a cross-category `leastTrainedCategory` used to live
 * here, and re-pointing a demoted hinge to "whatever muscle the week trains
 * least" was wrong in three separate ways, all of them measured on shipped
 * code:
 *
 *   1. It DELETED the week's only direct hamstring work. Both the 4-day and
 *      6-day builds authored a Romanian deadlift alongside the main pull; the
 *      per-session cap demoted it, and because `hip_dominant` was the one
 *      expensive pattern, the replacement could never be another hinge.
 *      Hamstring volume halved (4-day: 12 → 6 weekly sets, under the
 *      landmark low) — a rule meant to protect the lower back quietly
 *      removed the posterior-chain training instead.
 *   2. It put UPPER-BODY work on "Lower — Deadlift Focus" — a bench press on
 *      most draws, a bicep curl on others — because whatever the week trained
 *      least won the slot. (Which of the two you got depended on the random
 *      accessory pick, now removed; two independent measurements of this same
 *      day disagreed for exactly that reason.) Guarding it with a day-type
 *      allow-list treated the symptom; the premise was the defect. What
 *      belongs in a slot is decided by the BUILDER that authored the day, and
 *      the cap has no business overriding it.
 *   3. Rebuilding the slot from scratch shipped **0 kg prescriptions** — a
 *      re-pointed accessory was minted uncalibrated and the seeding pass
 *      skipped accessories, so nothing ever filled the number in.
 *
 * Keeping the category makes all three impossible by construction: the day
 * keeps its character, the muscle keeps its volume, and the slot keeps its
 * load. Only the variation changes, which is the one thing the cap is
 * actually trying to change.
 */
export function lowCostAlternative(
  category: MovementCategory,
  idsInDay: ReadonlySet<string>,
  isMain = false,
  experience?: Experience
): { id: string; name: string } | null {
  if (!EXPENSIVE_PATTERNS.has(category)) return null;
  const ranked = DEMOTION_ORDER[isMain ? "main" : "accessory"];
  const options = exerciseBank[category] ?? [];
  for (const id of ranked) {
    if (idsInDay.has(id)) continue;
    const opt = options.find((o) => o.id === id);
    if (opt && allowsComplexity(experience, opt.complexity)) {
      return { id: opt.id, name: exerciseDisplayName(opt.id) };
    }
  }
  return null;
}
