/**
 * The three weeks after a marathon or longer, over many plans: a leg lift's
 * weight only climbs. The first week had half weights for five days, then
 * the plan's own on day 6, and the second week came down to a step back, so
 * the heaviest squats of the fortnight came first (owner, 25 December 2026).
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { liftSessionPurpose } from "@/lib/liftSessionPurpose";
import { loadsTheLegs } from "../easierToday";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { advanceWeek } from "../programEngine";
import { applySessionProgression } from "../sessionCompletion";
import { loadGridFor } from "../loadSteps";
import {
  loweringOf,
  type ProgramExercise,
  type ProgramState,
} from "../programTypes";

const EPS = 1e-6;
/** The Monday of race week, and of the three weeks after it. */
const RACE_WEEK = "2027-04-12";
const plus = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));
const [FIRST, SECOND, THIRD] = [7, 14, 21].map((n) => plus(RACE_WEEK, n));

type Save = "none" | "length" | "days" | "next race";
interface Setup {
  liftDays: number;
  runDays: number;
  goal: string;
  experience: string;
  equipment: string;
  minutes: number;
  unit: "kg" | "lbs";
  smallPlates: boolean;
  distance: string;
  raceDay: number;
  /** The plan's weights, as a share of the ones setup starts at. */
  strength: number;
  /** Lifts lowered after two misses, on their way back up. */
  climbing: boolean;
  /** Lifts whose last session was a step under the plan's weight. */
  held: boolean;
  bookedOnRaceDay: boolean;
  /** Sessions done in the first and second week, and a save made then. */
  done: [number, number];
  saves: [Save, Save];
  saveDay: number;
}

const setups: fc.Arbitrary<Setup> = fc.record({
  liftDays: fc.integer({ min: 2, max: 7 }),
  runDays: fc.integer({ min: 2, max: 6 }),
  goal: fc.constantFrom("general", "running", "strength", "hypertrophy"),
  experience: fc.constantFrom("beginner", "intermediate", "advanced"),
  equipment: fc.constantFrom("full_gym", "home_gym", "minimal"),
  minutes: fc.constantFrom(45, 60, 90),
  unit: fc.constantFrom("kg" as const, "lbs" as const),
  smallPlates: fc.boolean(),
  distance: fc.constantFrom("marathon", "50k", "50mi", "100k"),
  raceDay: fc.integer({ min: 0, max: 6 }),
  strength: fc.double({ min: 0.3, max: 2.5, noNaN: true }),
  climbing: fc.boolean(),
  held: fc.boolean(),
  bookedOnRaceDay: fc.boolean(),
  done: fc.tuple(
    fc.integer({ min: 0, max: 7 }),
    fc.integer({ min: 0, max: 7 })
  ),
  saves: fc.tuple(
    fc.constantFrom<Save>("none", "length", "days", "next race"),
    fc.constantFrom<Save>("none", "length", "days", "next race")
  ),
  saveDay: fc.integer({ min: 0, max: 6 }),
});

/** Every loaded leg lift, by its slot in the plan. */
const legsOf = (state: ProgramState) =>
  state.workouts.flatMap((day, index) =>
    day.exercises
      .filter((ex) => loadsTheLegs(ex) && planWeight(ex) > 0)
      .map((ex) => ({ ex, day, index }))
  );
/** What the sessions done have on record, lift by lift. */
const recordsOf = (state: ProgramState) =>
  state.workouts
    .filter((d) => d.completed)
    .map((d) => [
      d.dayName,
      ...d.exercises.filter(loadsTheLegs).map((ex) => ex.performanceHistory),
    ]);
/** The weight the plan has for a lift, behind any lighter one. */
const planWeight = (ex: ProgramExercise) => {
  const lowering = loweringOf(ex);
  return Math.max(
    ex.weight,
    ex.preDeloadWeight ?? 0,
    lowering?.unit === "kg" ? lowering.from : 0
  );
};
const repsOf = (ex: ProgramExercise) => ex.baseReps ?? ex.reps;
const at = (ex: ProgramExercise) => `${ex.exerciseId} ${ex.weight}`;

/** The next sessions of the week done as they ask, on these days. */
function lift(state: ProgramState, dates: string[]): ProgramState {
  let next = state;
  for (const date of dates) {
    const index = next.workouts.findIndex((d) => !d.completed && !d.skipped);
    if (index < 0) return next;
    const { exercises } = next.workouts[index];
    next = applySessionProgression(next, index, {
      completionId: date,
      date,
      prescription: { exercises, progressionBaseline: exercises },
      setLogs: exercises.map((ex) =>
        Array.from({ length: ex.sets }, () => ({
          weight: ex.weight,
          reps: ex.reps,
          completed: true,
        }))
      ),
    });
    next = {
      ...next,
      workouts: next.workouts.map((d, i) =>
        i === index ? { ...d, completed: true } : d
      ),
    };
  }
  return next;
}

function season(setup: Setup) {
  const race = plus(RACE_WEEK, setup.raceDay);
  const input = {
    primaryGoal: setup.goal,
    experience: setup.experience,
    nutritionPhase: "recomp",
    bodyweightKg: 74,
    liftDays: setup.liftDays,
    equipment: setup.equipment,
    sessionMinutes: setup.minutes,
    runMode: "race_prep",
    weeklyRunDays: setup.runDays,
    raceGoal: { distance: setup.distance, targetDate: race },
    injuries: [],
    currentDate: "2027-01-04",
    preserveHistory: false,
    smallPlates: setup.smallPlates,
    loadUnit: setup.unit,
  } as unknown as PlanBuilderInput;
  const built = buildPlan(input);
  const grid = (id: string) => loadGridFor(id, setup.smallPlates, setup.unit);
  /** A plan some months in: its own weights, with sessions behind them. */
  const own = (ex: ProgramExercise): ProgramExercise => {
    if (!(ex.weight > 0)) return ex;
    const steps = grid(ex.exerciseId);
    const from = Math.max(
      ex.exerciseId === "squat" || ex.exerciseId === "deadlift" ? 25 : 0,
      ex.weight * setup.strength
    );
    const plan = steps.nearest(from) || steps.above(0);
    const under = steps.below(plan) || plan;
    const climbs = setup.climbing && under < plan;
    const weight = climbs ? under : plan;
    const last = (setup.held && steps.below(weight)) || weight;
    return {
      ...ex,
      weight,
      ...(climbs
        ? {
            lowered: {
              exerciseId: ex.exerciseId,
              from: plan,
              unit: "kg",
              target: ex.reps,
              shown: true,
            } as const,
          }
        : {}),
      performanceHistory: [
        {
          date: "2027-04-05",
          weight: last,
          repsCompleted: ex.reps,
          repsTarget: ex.reps,
        },
      ],
      lastPerformance: {
        sets: ex.sets,
        reps: ex.reps,
        weight: last,
        completed: true,
      },
    };
  };
  let raceWeek: ProgramState = {
    ...built.programState,
    raceWeek: "race",
    currentPhase: "deload",
    liftWeekKey: RACE_WEEK,
    runPlan: {
      mode: "race_prep",
      raceGoal: { distance: setup.distance, targetDate: race },
      ...(setup.bookedOnRaceDay ? {} : { phase: "recovery" }),
    },
    workouts: built.programState.workouts.map((day, i) => ({
      ...day,
      exercises: day.exercises.map(own),
      completed: i === 0,
      skipped: i > 0,
    })),
  };
  let schedule = built.weekSchedule;
  let current = input;
  const save = (state: ProgramState, kind: Save, today: string) => {
    if (kind === "none") return state;
    const next = {
      ...current,
      currentDate: today,
      existingState: state,
      preserveHistory: true,
      previousExperience: setup.experience,
      previousSessionMinutes: current.sessionMinutes,
      ...(kind === "length"
        ? { sessionMinutes: current.sessionMinutes === 60 ? 45 : 60 }
        : {}),
      ...(kind === "days"
        ? { liftDays: current.liftDays === 7 ? 3 : current.liftDays + 1 }
        : {}),
      raceGoal: { distance: "10k", targetDate: "2027-08-01" },
    } as PlanBuilderInput;
    const out = buildPlan(next);
    current = next;
    schedule = out.weekSchedule;
    return out.programState;
  };
  const roll = (state: ProgramState, week: string) =>
    advanceWeek(state, setup.experience as never, week, null, {
      weekSchedule: schedule,
    });
  if (setup.bookedOnRaceDay) raceWeek = save(raceWeek, "next race", race);
  return {
    race,
    raceWeek,
    save,
    roll,
    grid,
    schedule: () => schedule,
  };
}

describe("the weeks after a marathon or longer", () => {
  it("only climb, on every leg lift, whatever is saved in them", () => {
    let later = 0;
    let saved = 0;
    assertProperty(
      fc.property(setups, (setup) => {
        const { race, raceWeek, save, roll, grid, schedule } = season(setup);
        const lastFree = plus(race, 5);
        const onTheKit = (state: ProgramState) => {
          for (const { ex } of legsOf(state))
            expect(
              Math.abs(grid(ex.exerciseId).nearest(ex.weight) - ex.weight),
              at(ex)
            ).toBeLessThan(EPS);
        };
        /** The week's days to lift, Monday first. */
        const liftDays = (week: string) =>
          Array.from({ length: 7 }, (_, n) => plus(week, n)).filter((date) => {
            const { type } = schedule().find(
              (d) => d.day === parseLocalDate(date).getDay()
            )!;
            return type === "lift" || type === "both";
          });
        /** The date each session still to do falls on, by its place. */
        const datesOf = (state: ProgramState, free: string[]) => {
          const waiting = state.workouts.flatMap((d, i) =>
            d.completed || d.skipped ? [] : [i]
          );
          return new Map(waiting.map((index, k) => [index, free[k]]));
        };
        /** What the first week asked of each slot, before it was lifted. */
        const asked = new Map<
          string,
          { lift: string; weight: number; plan: number; reps: number }
        >();
        /** That, for a slot still comparable to it. Days built again give a
         *  slot other reps, and one weight to a lift that had two. */
        let rebuilt = false;
        const askedOf = (ex: ProgramExercise) => {
          const before = asked.get(ex.instanceId!);
          if (!before || !rebuilt) return before;
          const alike = [...asked.values()]
            .filter((b) => b.lift === ex.exerciseId)
            .every((b) => b.plan === before.plan && b.reps === repsOf(ex));
          return before.lift === ex.exerciseId && alike ? before : undefined;
        };
        const readFirst = (state: ProgramState, free: string[]) => {
          expect(state.raceWeek).toBe("after");
          onTheKit(state);
          const dates = datesOf(state, free);
          // The same lift on one of the race's days is under its later one.
          const inside = legsOf(state).filter(({ day, index }) => {
            const date = dates.get(index);
            return !day.completed && date !== undefined && date <= lastFree;
          });
          for (const { ex, day, index } of legsOf(state))
            for (const early of inside)
              if (
                !day.completed &&
                (dates.get(index) ?? "9999") > lastFree &&
                early.ex.exerciseId === ex.exerciseId &&
                planWeight(early.ex) === planWeight(ex)
              )
                expect(early.ex.weight, at(ex)).toBeLessThanOrEqual(ex.weight);
          for (const { ex, day, index } of legsOf(state)) {
            if (day.completed) continue;
            const plan = planWeight(ex);
            asked.set(ex.instanceId!, {
              lift: ex.exerciseId,
              weight: ex.weight,
              plan,
              reps: repsOf(ex),
            });
            const date = dates.get(index);
            // The words say which of the two it is.
            const says =
              liftSessionPurpose(state, day, date ?? plus(FIRST, 6)) ?? "";
            const half = says.includes("about half weight");
            const back = says.includes("a little lighter than your plan’s");
            if (date !== undefined && date > lastFree) {
              later++;
              // Lighter, where the kit has anything lighter.
              if (grid(ex.exerciseId).below(plan) >= 25)
                expect(ex.weight, `${at(ex)} on ${date}`).toBeLessThan(plan);
              if (ex.weight < plan) expect(half || back, says).toBe(true);
            } else if (date !== undefined && plan >= 60) {
              expect(ex.weight, `${at(ex)} on ${date}`).toBeLessThan(
                plan * 0.65
              );
              expect(half, says).toBe(true);
            }
          }
        };

        let first = roll(raceWeek, FIRST);
        readFirst(first, liftDays(FIRST));
        const today = plus(FIRST, setup.saveDay);
        // The sessions done by then, the last of them on the last day to lift.
        const by = liftDays(FIRST).filter((date) => date <= today);
        const done = by.slice(Math.max(0, by.length - setup.done[0]));
        first = lift(first, done);
        const records = recordsOf(first);
        first = save(first, setup.saves[0], today);
        if (setup.saves[0] !== "none") {
          saved++;
          // A session done keeps its record.
          if (setup.saves[0] !== "days")
            expect(recordsOf(first)).toEqual(records);
          asked.clear();
          readFirst(
            first,
            liftDays(FIRST).filter(
              (date) => date >= today && !done.includes(date)
            )
          );
        }

        /** The second week's weights against the first's and the plan's. */
        let second = roll(first, SECOND);
        const readSecond = (state: ProgramState) => {
          expect(state.raceWeek).toBe("back");
          onTheKit(state);
          for (const { ex, day } of legsOf(state)) {
            expect(ex.preDeloadWeight).toBeUndefined();
            if (day.completed) continue;
            const plan = planWeight(ex);
            const steps = grid(ex.exerciseId);
            // One step back from the plan, never two. A slot built again
            // for other reps rounds both weights, so it can be a plate out.
            const back = Math.min(steps.below(plan), steps.nearest(plan * 0.9));
            expect(ex.weight, `${at(ex)} of ${plan}`).toBeGreaterThanOrEqual(
              (rebuilt ? steps.below(back) : back) - EPS
            );
            const before = askedOf(ex);
            if (!before) continue;
            expect(
              ex.weight,
              `${at(ex)}, was ${before.weight} of ${before.plan}`
            ).toBeGreaterThanOrEqual(before.weight - EPS);
            expect(ex.weight, at(ex)).toBeLessThanOrEqual(before.plan + EPS);
            // Never a step off a step: the plan's weight is still behind it.
            expect(plan, at(ex)).toBeGreaterThanOrEqual(before.plan - EPS);
          }
        };
        readSecond(second);
        const start = new Map(
          legsOf(second).map(({ ex }) => [ex.instanceId!, ex.weight])
        );
        second = lift(second, liftDays(SECOND).slice(0, setup.done[1]));
        // New days have no sessions behind them yet, and a second save would
        // read their weights from the saved workouts, which are not here.
        const again = setup.saves[0] === "days" ? "none" : setup.saves[1];
        second = save(second, again, plus(SECOND, setup.saveDay));
        rebuilt = again === "days";
        readSecond(second);

        // The third week is the plan's: every set, and each lift at its
        // weight or on its way there, never lighter than the second began.
        const third = roll(second, THIRD);
        expect(third.raceWeek).not.toBe("back");
        expect(third.currentPhase).toBe("progression");
        onTheKit(third);
        for (const { ex } of legsOf(third)) {
          expect(ex.preDeloadWeight).toBeUndefined();
          expect(ex.sets, at(ex)).toBe(ex.baseSets);
          const before = askedOf(ex);
          if (before)
            expect(planWeight(ex), at(ex)).toBeGreaterThanOrEqual(
              before.plan - EPS
            );
          const from = start.get(ex.instanceId!);
          if (from !== undefined && (before || !rebuilt))
            expect(ex.weight, at(ex)).toBeGreaterThanOrEqual(from - EPS);
        }
      })
    );
    // The cases this is about were drawn.
    expect(later).toBeGreaterThan(100);
    expect(saved).toBeGreaterThan(20);
  });
});
