/**
 * The next race booked soon after a marathon or longer. The race just run
 * decides the two weeks after it, whatever the next one is and whenever it
 * is booked: a 10K three weeks after a marathon made them its taper, with
 * squats at full weight on the Monday, and a 5K two weeks after a 100 km had
 * them at full weight on day two (25 December 2026).
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  wholeWeeksBetween,
} from "@/lib/dateHelpers";
import { legFreeDays, liftDatesOf, stepsBackIn } from "../afterRace";
import { lightLegsFrom } from "../beforeRace";
import { loadsTheLegs } from "../easierToday";
import { loadGridFor } from "../loadSteps";
import { applySessionProgression } from "../sessionCompletion";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { advanceWeek } from "../programEngine";
import type { ProgramExercise, ProgramState } from "../programTypes";
import { planWeightOf } from "../fullLoad";
import { raceBlockWeek } from "../weekPrescription";

const EPS = 0.01;
const RACE_WEEK = "2027-04-12";
const plus = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));
const FIRST = plus(RACE_WEEK, 7);
const SECOND = plus(RACE_WEEK, 14);
const THIRD = plus(RACE_WEEK, 21);

interface Setup {
  liftDays: number;
  runDays: number;
  experience: string;
  equipment: string;
  minutes: number;
  unit: "kg" | "lbs";
  raced: string;
  /** Race day, from the Monday of its week. */
  raceDay: number;
  next: string;
  /** Days from the one race to the other: two to six weeks. */
  apart: number;
  /** Days after the race the next is booked, before the second week ends. */
  booked: number;
  /** Another save the day after booking, with a day more to lift. */
  moreDays: boolean;
  /** Sessions done in the first week, as they ask. */
  done: number;
}

const setups: fc.Arbitrary<Setup> = fc.record({
  liftDays: fc.integer({ min: 2, max: 5 }),
  runDays: fc.integer({ min: 2, max: 5 }),
  experience: fc.constantFrom("beginner", "intermediate", "advanced"),
  equipment: fc.constantFrom("full_gym", "home_gym"),
  minutes: fc.constantFrom(45, 60),
  unit: fc.constantFrom("kg" as const, "lbs" as const),
  raced: fc.constantFrom("half", "marathon", "50k", "50mi", "100k"),
  raceDay: fc.integer({ min: 4, max: 6 }),
  next: fc.constantFrom("5k", "10k", "half", "marathon", "50k"),
  apart: fc.integer({ min: 14, max: 42 }),
  booked: fc.integer({ min: 0, max: 12 }),
  moreDays: fc.boolean(),
  done: fc.integer({ min: 0, max: 6 }),
});

const legsOf = (state: ProgramState) =>
  state.workouts.flatMap((day, index) =>
    day.exercises
      .filter((ex) => loadsTheLegs(ex) && planWeightOf(ex) >= 60)
      .map((ex) => ({ ex, day, index }))
  );
const at = (ex: ProgramExercise) =>
  `${ex.exerciseId} ${ex.weight} of ${planWeightOf(ex)}`;

function season(setup: Setup) {
  const race = plus(RACE_WEEK, setup.raceDay);
  const nextRace = plus(race, setup.apart);
  const input = {
    primaryGoal: "general",
    experience: setup.experience,
    nutritionPhase: "recomp",
    bodyweightKg: 78,
    liftDays: setup.liftDays,
    equipment: setup.equipment,
    sessionMinutes: setup.minutes,
    runMode: "race_prep",
    weeklyRunDays: setup.runDays,
    raceGoal: { distance: setup.raced, targetDate: race },
    injuries: [],
    currentDate: "2027-01-04",
    preserveHistory: false,
    loadUnit: setup.unit,
  } as unknown as PlanBuilderInput;
  const built = buildPlan(input);
  const grid = (id: string) => loadGridFor(id, false, setup.unit);
  let state: ProgramState = {
    ...built.programState,
    raceWeek: "race",
    currentPhase: "deload",
    liftWeekKey: RACE_WEEK,
    runPlan: {
      mode: "race_prep",
      phase: "recovery",
      raceGoal: { distance: setup.raced, targetDate: race },
    } as ProgramState["runPlan"],
    // A plan some months in: twice what setup starts at, and lifted.
    workouts: built.programState.workouts.map((day, i) => ({
      ...day,
      exercises: day.exercises.map((ex) => {
        if (!(ex.weight > 0)) return ex;
        const weight = grid(ex.exerciseId).nearest(ex.weight * 2);
        const { sets, reps } = ex;
        return {
          ...ex,
          weight,
          baseSets: sets,
          performanceHistory: [
            {
              date: "2027-04-05",
              weight,
              repsCompleted: reps,
              repsTarget: reps,
            },
          ],
          lastPerformance: { sets, reps, weight, completed: true },
        };
      }),
      completed: i === 0,
      skipped: i > 0,
    })),
  };
  let schedule = built.weekSchedule;
  let current = input;
  const save = (today: string, over: Partial<PlanBuilderInput> = {}) => {
    current = {
      ...current,
      ...over,
      currentDate: today,
      existingState: state,
      preserveHistory: true,
      previousExperience: setup.experience,
      previousSessionMinutes: setup.minutes,
      previousLimits: { injuries: [], equipment: setup.equipment },
      raceGoal: { distance: setup.next, targetDate: nextRace },
    } as PlanBuilderInput;
    const out = buildPlan(current);
    schedule = out.weekSchedule;
    state = out.programState;
  };
  const roll = (week: string) => {
    const plan = state.runPlan!;
    const away = wholeWeeksBetween(
      week,
      localWeekKey(parseLocalDate(nextRace))
    );
    const isNext = plan.raceGoal?.targetDate === nextRace;
    const block = isNext
      ? raceBlockWeek({ ...plan, currentWeek: plan.totalWeeks! - 1 - away })
      : null;
    state = advanceWeek(state, setup.experience as never, week, block, {
      weekSchedule: schedule,
    });
  };
  /** The next sessions of the week done, every set of them. */
  const lift = (sessions: number) => {
    for (let n = 0; n < sessions; n++) {
      const index = state.workouts.findIndex((d) => !d.completed && !d.skipped);
      if (index < 0) return;
      const { exercises } = state.workouts[index];
      const id = `${state.liftWeekKey} ${n}`;
      const next = applySessionProgression(state, index, {
        completionId: id,
        date: state.liftWeekKey!,
        prescription: { exercises, progressionBaseline: exercises },
        setLogs: exercises.map((ex) =>
          Array.from({ length: ex.sets }, () => ({
            weight: ex.weight,
            reps: ex.reps,
            completed: true,
          }))
        ),
      });
      state = {
        ...next,
        workouts: next.workouts.map((d, i) =>
          i === index ? { ...d, completed: true } : d
        ),
      };
    }
  };
  /** The saves made in the week starting `week`. */
  const savesIn = (week: string) => {
    const day = plus(race, setup.booked);
    if (localWeekKey(parseLocalDate(day)) === week) save(day);
    const later = plus(day, 1);
    if (setup.moreDays && localWeekKey(parseLocalDate(later)) === week)
      save(later, { liftDays: setup.liftDays + 1 });
  };
  return {
    race,
    nextRace,
    grid,
    savesIn,
    lift,
    roll,
    state: () => state,
    schedule: () => schedule,
    booked: () => state.runPlan?.raceGoal?.targetDate === nextRace,
  };
}

/** The first day the week still has to lift on. */
const from = (setup: Setup, race: string, week: string) => {
  const last = plus(race, setup.booked + (setup.moreDays ? 1 : 0));
  return last > week ? last : week;
};

describe("the next race booked two to six weeks after a long one", () => {
  it("leaves the legs their light days, then a step back, in its taper too", () => {
    let light = 0;
    let tapers = 0;
    assertProperty(
      fc.property(setups, (setup) => {
        const it = season(setup);
        const full = new Map(
          legsOf(it.state()).map(({ ex }) => [ex.instanceId, planWeightOf(ex)])
        );
        /** The weight a lift goes back to: its own from before the race,
         *  never a step off a step. Days built again move the slots. */
        const keepsItsWeight = (ex: ProgramExercise) => {
          if (!setup.moreDays && full.has(ex.instanceId))
            expect(planWeightOf(ex), at(ex)).toBeCloseTo(
              full.get(ex.instanceId)!,
              1
            );
        };
        const lastFree = plus(it.race, legFreeDays(setup.raced));
        /** Half its weight on the days with nothing heavy, on its steps. */
        const readFirst = (since: string) => {
          const state = it.state();
          const dates = liftDatesOf(FIRST, it.schedule()).filter(
            (date) => date >= since
          );
          const waiting = state.workouts.flatMap((d, i) =>
            d.completed || d.skipped ? [] : [i]
          );
          for (const { ex, index } of legsOf(state)) {
            keepsItsWeight(ex);
            const date = dates[waiting.indexOf(index)];
            if (waiting.includes(index) && date && date <= lastFree) {
              light++;
              expect(ex.weight, `${at(ex)} on ${date}`).toBeLessThanOrEqual(
                it.grid(ex.exerciseId).above(planWeightOf(ex) / 2) + EPS
              );
            }
          }
        };
        const readSecond = () => {
          const state = it.state();
          const away = it.booked()
            ? wholeWeeksBetween(
                SECOND,
                localWeekKey(parseLocalDate(it.nextRace))
              )
            : Infinity;
          if (away <= 2) {
            tapers++;
            expect(state.currentPhase).toBe("deload");
            expect(state.raceWeek).toBe(away === 0 ? "race" : "taper");
          }
          for (const { ex, day } of legsOf(state)) {
            if (day.completed || day.skipped) continue;
            keepsItsWeight(ex);
            // The taper's fewer sets, or one fewer in an ordinary week.
            const base = ex.baseSets ?? ex.sets;
            expect(ex.sets, at(ex)).toBe(
              Math.max(1, away <= 2 ? Math.ceil(base / 2) : base - 1)
            );
            const name = `${at(ex)} in the second week`;
            expect(ex.weight, name).toBeLessThan(planWeightOf(ex));
            // A step back, not the days after the race again; at half in
            // the next race's own race week, and in the five days before it
            // where it falls early in the next (`layBeforeRace`).
            const close =
              away === 0 ||
              (away === 1 && lightLegsFrom(state.runPlan)! <= plus(SECOND, 6));
            expect(ex.weight / planWeightOf(ex), name).toBeGreaterThan(
              close ? 0.3 : 0.7
            );
          }
        };

        it.savesIn(RACE_WEEK);
        it.roll(FIRST);
        expect(it.state().raceWeek).toBe("after");
        readFirst(FIRST);
        it.savesIn(FIRST);
        readFirst(from(setup, it.race, FIRST));
        it.lift(setup.done);
        it.roll(SECOND);
        if (stepsBackIn(setup.raced)) {
          readSecond();
          it.savesIn(SECOND);
          readSecond();
        }
        it.roll(THIRD);
        for (const { ex } of legsOf(it.state())) keepsItsWeight(ex);
        expect(it.state().raceRun?.targetDate).not.toBe(it.race);
      })
    );
    // Not vacuous.
    expect(light).toBeGreaterThan(80);
    expect(tapers).toBeGreaterThan(20);
  });
});
