/**
 * How often a new plan works each muscle (Eng1 call 5, 28 November 2026,
 * replacing Lift4 (5)'s "every muscle at least twice a week").
 *
 *   - The big muscles, legs, back, chest and shoulders, are worked on two
 *     days a week, on a plan of two or more days.
 *   - The small ones, calves, side delts, abs and arms, get a lift of their
 *     own at least once a week.
 *
 * A muscle is worked on a day when one of the day's lifts counts sets toward
 * it, as the volume model counts them (ADR-0010): its primary muscle and each
 * secondary, so a row works the biceps and a press the triceps. The builders'
 * compound lifts give every big muscle two days. A small muscle's direct
 * work is a lift whose own muscle it is (`primaryJudgementForExercise`): a
 * curl for the biceps, a raise for the side delts. A second day of it cost a
 * main lift's time once the time fit took lifts from the end of a day
 * (ADR-0013's consequences; deep dive decision 4), so once is the rule; the
 * lifting evidence counts twice a week per muscle a sensible default, not a
 * floor (`docs/training-deep-dive-2026-11/why-it-did-not-land.md`).
 *
 * The time fit (`sessionFit.ts`) takes lifts from the end of a day, where
 * these go, so time still wins in the end.
 */
import { inferMovementCategory } from "@/lib/exerciseMovementCategory";
import { exerciseDisplayName } from "./variationBank";
import {
  JUDGEMENT_MUSCLE_ORDER,
  primaryJudgementForExercise,
  weeklyVolumeByJudgementMuscle,
  type JudgementMuscle,
  type VolumeDay,
} from "./volumeModel";
import type { ProgramExercise, WorkoutDay } from "./programTypes";

/** The days a week each big muscle is worked on, at least. */
export const WEEKLY_FREQUENCY = 2;

/** The small muscles (Eng1 call 5: calves, side delts, abs and arms): a lift
 *  of their own at least once a week. Every other judgement muscle is a big
 *  one, worked on `WEEKLY_FREQUENCY` days. "Shoulders" are the front and rear
 *  delts; the side delts are the call's own small muscle. */
export const DIRECT_ONCE_MUSCLES: ReadonlySet<JudgementMuscle> = new Set([
  "SideDelts",
  "Triceps",
  "Biceps",
  "Calves",
  "Abs",
]);

/** The days of a week each muscle is worked on. */
export function daysPerMuscle(
  days: readonly VolumeDay[]
): Map<JudgementMuscle, number> {
  const counts = new Map<JudgementMuscle, number>();
  for (const day of days) {
    for (const { muscle } of weeklyVolumeByJudgementMuscle([day])) {
      counts.set(muscle, (counts.get(muscle) ?? 0) + 1);
    }
  }
  return counts;
}

/** The lift a muscle gets when the week has none to repeat: simple, common,
 *  and a muscle's own (the equipment and injury passes swap it like any
 *  other). */
const DIRECT_LIFT: Record<JudgementMuscle, string> = {
  Chest: "db-bench",
  FrontDelts: "db-shoulder-press",
  SideDelts: "lateral-raise",
  RearDelts: "face-pulls",
  Triceps: "rope-tricep-pushdown",
  Lats: "lat-pulldown",
  UpperBack: "seated-row",
  LowerBack: "romanian-deadlift",
  Biceps: "db-curl",
  Quads: "leg-press",
  Hamstrings: "seated-leg-curl",
  Glutes: "hip-thrust",
  Calves: "standing-calf-raise",
  Abs: "cable-crunch",
};

const LOWER_BODY: ReadonlySet<JudgementMuscle> = new Set([
  "Quads",
  "Hamstrings",
  "Glutes",
  "Calves",
  "LowerBack",
]);

/** Whether a day of this type is where the muscle's work belongs: an
 *  upper-body muscle on an upper, push, pull or full-body day, a lower-body
 *  one on a lower, legs or full-body day, and abs on any. */
function belongsOn(dayType: string, muscle: JudgementMuscle): boolean {
  if (muscle === "Abs" || dayType === "full_body") return true;
  const lower = dayType === "lower" || dayType === "legs";
  return LOWER_BODY.has(muscle) ? lower : !lower;
}

/** What the plan reads of a lift here. */
type PlannedLift = Pick<
  ProgramExercise,
  "exerciseId" | "movementCategory" | "sets" | "isAccessory"
>;

const workingSets = (lifts: readonly PlannedLift[]) =>
  lifts.reduce((n, e) => n + (e.sets ?? 0), 0);

/** Whether a day holds a lift of the muscle's own, with sets in it. */
const hasDirectWork = (
  lifts: readonly PlannedLift[],
  muscle: JudgementMuscle
) =>
  lifts.some(
    (e) => (e.sets ?? 0) > 0 && primaryJudgementForExercise(e) === muscle
  );

/**
 * The lifts a new plan needs for its weekly frequency (Eng1 call 5): which
 * day each goes on and what it is.
 *
 * A big muscle short of two days gets a lift on each day it lacks, up to
 * two: a day of its own kind first, then the day with the fewest working
 * sets. The lift is the week's own direct assistance lift for the muscle
 * where it has one, so one lift comes round twice, and otherwise
 * `DIRECT_LIFT`'s.
 *
 * A small muscle with no lift of its own in the week gets `DIRECT_LIFT`'s
 * once, chosen the same way.
 */
export function frequencyAdditions(
  days: readonly Pick<WorkoutDay, "dayType" | "exercises">[]
): Array<{ day: number; exerciseId: string }> {
  if (days.length === 0) return [];
  const additions: Array<{ day: number; exerciseId: string }> = [];
  // The week with the additions so far, so a muscle an earlier addition
  // reaches isn't given a lift of its own as well.
  const planned: PlannedLift[][] = days.map((d) => [...d.exercises]);
  const directLift = (muscle: JudgementMuscle): PlannedLift => ({
    exerciseId: DIRECT_LIFT[muscle],
    movementCategory: inferMovementCategory(
      exerciseDisplayName(DIRECT_LIFT[muscle]),
      DIRECT_LIFT[muscle]
    ),
    sets: 3,
    isAccessory: true,
  });
  const best = (
    candidates: { lifts: PlannedLift[]; i: number }[],
    muscle: JudgementMuscle,
    lift: PlannedLift,
    count: number
  ) =>
    [...candidates]
      .filter(
        ({ lifts }) => !lifts.some((e) => e.exerciseId === lift.exerciseId)
      )
      .sort(
        (a, b) =>
          Number(belongsOn(days[b.i].dayType, muscle)) -
            Number(belongsOn(days[a.i].dayType, muscle)) ||
          workingSets(a.lifts) - workingSets(b.lifts) ||
          a.i - b.i
      )
      .slice(0, count);
  for (const muscle of JUDGEMENT_MUSCLE_ORDER) {
    if (DIRECT_ONCE_MUSCLES.has(muscle)) {
      if (planned.some((lifts) => hasDirectWork(lifts, muscle))) continue;
      const lift = directLift(muscle);
      const everyDay = planned.map((lifts, i) => ({ lifts, i }));
      for (const { lifts, i } of best(everyDay, muscle, lift, 1)) {
        additions.push({ day: i, exerciseId: lift.exerciseId });
        lifts.push(lift);
      }
      continue;
    }
    if (days.length < WEEKLY_FREQUENCY) continue;
    const lacking = planned
      .map((lifts, i) => ({ lifts, i }))
      .filter(
        ({ lifts }) =>
          !weeklyVolumeByJudgementMuscle([{ exercises: lifts }]).some(
            (v) => v.muscle === muscle
          )
      );
    const short = WEEKLY_FREQUENCY - (planned.length - lacking.length);
    if (short <= 0) continue;
    const own = planned
      .flat()
      .find(
        (e) =>
          e.isAccessory === true && primaryJudgementForExercise(e) === muscle
      );
    const lift: PlannedLift = own ?? directLift(muscle);
    for (const { lifts, i } of best(lacking, muscle, lift, short)) {
      additions.push({ day: i, exerciseId: lift.exerciseId });
      lifts.push(lift);
    }
  }
  return additions;
}
