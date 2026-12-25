/**
 * A calf raise every week for someone who runs.
 *
 * The builders write one into every week, and sizing each day to the
 * person's time then took it out again: of 1,920 new runner plans tried, 832
 * held none. A runner's week that lost its calf raise gets one back where it
 * costs least, and only then: a plan that already holds one is untouched.
 *
 * What the evidence says, so that nothing here or on a screen claims more:
 *
 *   - Fourteen weeks of heavy ankle presses made the calf and its tendon
 *     stronger and running about 4% cheaper in oxygen (Albracht and
 *     Arampatzis 2013, doi 10.1007/s00421-012-2585-4; Bohm 2021, doi
 *     10.1098/rspb.2020.2784, the same laboratory, 13 trained in each).
 *     Eight weeks of it changed neither in twelve highly trained runners
 *     (Fletcher 2010, doi 10.1007/s00421-010-1582-8). All three used hard
 *     holds, not calf raises.
 *   - Raises done standing grow the calf more than raises done seated: ten
 *     sets a week for twelve weeks, in untrained people (Kinoshita 2023, doi
 *     10.3389/fphys.2023.1272106).
 *   - No trial was found of a calf raise once a week in runners, and none
 *     that a calf raise on its own prevents a running injury.
 *
 * So two or three sets a week are here because the lifts that stay (squats,
 * hinges) leave the calves almost no work of their own, not because they
 * make a runner faster or safer. The week, the sets and the order of what it
 * costs are Tropos heuristics.
 */
import type { LiftUnit } from "@/lib/liftLoad";
import { isLowerBodyDay } from "./easierToday";
import { plansPairs, withoutPairs, writePairs } from "./planSupersets";
import type {
  Experience,
  ProgramExercise,
  ProgramState,
  WorkoutDay,
} from "./programTypes";
import { MIN_FITTED_SETS, sessionFits } from "./sessionFit";

/** The catalogue's calf raises all end this way (`exercises.ts`). */
export const isCalfRaise = (ex: Pick<ProgramExercise, "exerciseId">): boolean =>
  ex.exerciseId.endsWith("calf-raise");

const holdsCalfRaise = (days: readonly Pick<WorkoutDay, "exercises">[]) =>
  days.some((day) => day.exercises.some(isCalfRaise));

/**
 * Whether the person has taken the calf raise out of the plan they have, for
 * good: days built again leave it out, however long ago that was.
 */
export const tookOutCalfRaise = (
  state: Pick<ProgramState, "workouts" | "calfRaiseOut"> | null | undefined
): boolean =>
  state?.calfRaiseOut === true && !holdsCalfRaise(state.workouts ?? []);

/**
 * A change the person made to the plan's lifts, with what it says about its
 * calf raise written on it: the last one removed or swapped out for good is
 * remembered, and one put back clears that. MIRROR of `withCalfRaiseChoice`
 * in functions/lib/programCommands.js, pinned by programCommands.cross.test.
 */
export function withCalfRaiseChoice(
  before: ProgramState,
  after: ProgramState
): ProgramState {
  if (holdsCalfRaise(after.workouts)) {
    if (after.calfRaiseOut === undefined) return after;
    const { calfRaiseOut: _back, ...rest } = after;
    return rest;
  }
  return holdsCalfRaise(before.workouts)
    ? { ...after, calfRaiseOut: true }
    : after;
}

/** Days about to be sized, without the calf raise the person took out. */
export const withoutCalfRaise = (week: WorkoutDay[]): WorkoutDay[] =>
  holdsCalfRaise(week)
    ? week.map((day) => ({
        ...day,
        exercises: day.exercises.filter((ex) => !isCalfRaise(ex)),
      }))
    : week;

/**
 * A runner's sized week with its calf raise back, or the week as it was
 * where it holds one, or no day can take one.
 *
 * It goes last on a day that already works the legs, at two sets, inside the
 * day's time. A day too full gives up sets from its supporting lifts, the
 * most sets first and then from the end, down to two each; no lift leaves
 * and no main lift gives a set. The day that gives up the fewest sets takes
 * it, then the one with the fewest sets. With no day for the loaded one, the bodyweight
 * raise, which needs no warm-up sets, is tried the same way.
 */
export function withCalfRaise(
  week: WorkoutDay[],
  /** The week as drafted, before its days were sized: the calf raise it had,
   *  with the person's history on it. */
  drafted: readonly WorkoutDay[],
  options: {
    minutes: number;
    experience: Experience | undefined;
    unit?: LiftUnit;
    /** Places in the week whose day comes while the legs are off after a
     *  race: passed over while another day can take it. With no other, the
     *  plan still has it, and that week's own rules make it light (half the
     *  weight, one set). */
    legsOff?: ReadonlySet<number>;
    /** The same slot as a bodyweight raise. */
    unloaded: (ex: ProgramExercise) => ProgramExercise;
  }
): WorkoutDay[] {
  if (holdsCalfRaise(week)) return week;
  const { minutes, experience, unit = "kg" } = options;
  const mine = (days: readonly WorkoutDay[]) =>
    days.flatMap((day) => day.exercises).find(isCalfRaise);
  const any = mine(drafted);
  if (!any) return week;
  const shape = plansPairs(minutes, experience) ? writePairs : withoutPairs;

  const place = (toLift: (ex: ProgramExercise) => ProgramExercise) => {
    let best: { at: number; day: WorkoutDay; cost: number[] } | null = null;
    week.forEach((day, at) => {
      if (!isLowerBodyDay(day)) return;
      const own = mine(drafted.filter((d) => d.dayName === day.dayName)) ?? any;
      const { supersetWith: _pair, ...lift } = toLift(own);
      const lifts = withoutPairs(day.exercises).map((ex) => ({ ...ex }));
      lifts.push({ ...lift, sets: MIN_FITTED_SETS });
      let given = 0;
      while (!sessionFits(shape(lifts), minutes, unit)) {
        const [cut] = lifts
          .map((ex, i) => ({ ex, i }))
          .filter(
            ({ ex }) =>
              ex.isAccessory === true &&
              ex.repUnit !== "seconds" &&
              ex.sets > MIN_FITTED_SETS
          )
          .sort((a, b) => b.ex.sets - a.ex.sets || b.i - a.i);
        if (!cut) return;
        cut.ex.sets -= 1;
        given += 1;
      }
      const cost = [
        options.legsOff?.has(at) ? 1 : 0,
        given,
        day.exercises.reduce((n, ex) => n + ex.sets, 0),
      ];
      const k = best ? cost.findIndex((c, i) => c !== best!.cost[i]) : 0;
      if (!best || (k >= 0 && cost[k] < best.cost[k]))
        best = { at, day: { ...day, exercises: shape(lifts) }, cost };
    });
    return best as { at: number; day: WorkoutDay } | null;
  };

  const placed = place((ex) => ex) ?? place(options.unloaded);
  return placed
    ? week.map((day, at) => (at === placed.at ? placed.day : day))
    : week;
}
