/**
 * The way back from a marathon outlives a change to the plan. Each leg lift
 * starts a step under its own weight and climbs back to it a session at a
 * time. A lift done once since the race forgot why it was lighter, so a plan
 * built again, a new focus, a training block or Train's Replace took the
 * weight it had climbed to for the lift's own: a squat at 87.5 kg before the
 * race was at 82.5 twelve weeks after it (25 December 2026).
 */
import { describe, expect, it } from "vitest";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { CommandSender } from "@/test/sim/commands";
import { loadsTheLegs } from "../easierToday";
import { fullLoadOf, planWeightOf } from "../fullLoad";
import { loadGridFor } from "../loadSteps";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { withKeptOnReset } from "../resetKeeps";
import {
  advanceWeek,
  legsBackIn,
  generateProgram,
  resetToBaseSets,
} from "../programEngine";
import { workoutDayPrecondition } from "../programCommandPrecondition";
import type { ProgramExercise, ProgramState } from "../programTypes";
import { withLightLegs } from "../afterRace";
import { applySessionProgression } from "../sessionCompletion";
import {
  addedLiftWeight,
  climbingLoadFor,
  withLastLoads,
} from "../carriedLoads";
import { lastSetsByExercise } from "../lastSets";
import { swappedForToday } from "../sessionSwap";
import { replacementLoads, standInLoads } from "../standInLoads";
import { weightAfterExerciseSwap } from "../startingLoads";
import { liftWorkoutExercises } from "@/lib/liftCompletion";

const RACE = "2027-04-18";
const plus = (days: number) =>
  localDateString(addLocalDays(parseLocalDate(RACE), days));
const profile = {
  experience: "intermediate",
  weightKg: 78,
  primaryGoal: "general",
} as unknown as UserProfile;

type Saved = Parameters<typeof lastSetsByExercise>[0][number];

/** An intermediate some months in, on race week's Monday. */
function lifter(liftDays: number) {
  const input = {
    primaryGoal: "general",
    experience: "intermediate",
    nutritionPhase: "recomp",
    bodyweightKg: 78,
    liftDays,
    equipment: "full_gym",
    sessionMinutes: 45,
    runMode: "freeform",
    weeklyRunDays: 0,
    injuries: [],
    currentDate: "2027-01-04",
    preserveHistory: false,
  } as unknown as PlanBuilderInput;
  const built = buildPlan(input);
  const full: ProgramState = {
    ...built.programState,
    liftWeekKey: plus(-6),
    workouts: built.programState.workouts.map((day) => ({
      ...day,
      exercises: day.exercises.map((ex) => {
        if (!(ex.weight > 0)) return ex;
        const weight = loadGridFor(ex.exerciseId, false, "kg").nearest(
          ex.weight * 1.6
        );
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
    })),
  };
  return { input, full, schedule: built.weekSchedule };
}

/** The plan's next session done as it asks, with what is saved of it. */
function lift(
  state: ProgramState,
  saved: Saved[],
  over: Partial<Parameters<typeof applySessionProgression>[2]> = {},
  share = 1
): ProgramState {
  const index = state.workouts.findIndex((d) => !d.completed && !d.skipped);
  if (index < 0) return state;
  const planned = state.workouts[index].exercises;
  const exercises = planned.map((ex) => ({
    ...ex,
    weight: loadGridFor(ex.exerciseId, false, "kg").nearest(ex.weight * share),
  }));
  const setLogs = exercises.map((ex) =>
    Array.from({ length: ex.sets }, () => ({
      weight: ex.weight,
      reps: ex.reps,
      completed: true,
    }))
  );
  saved.unshift({
    exercises: liftWorkoutExercises(
      exercises,
      setLogs,
      undefined,
      undefined,
      planned
    ),
  });
  const next = applySessionProgression(state, index, {
    completionId: `${state.liftWeekKey} ${index} ${saved.length}`,
    date: state.liftWeekKey!,
    prescription: { exercises, progressionBaseline: planned },
    setLogs,
    ...over,
  });
  return {
    ...next,
    workouts: next.workouts.map((d, i) =>
      i === index ? { ...d, completed: true } : d
    ),
  };
}

/** The race run, and every session since done, up to `day` days after it. */
function after(liftDays: number, day: number) {
  const { input, full, schedule } = lifter(liftDays);
  const saved: Saved[] = [];
  let state: ProgramState = {
    ...full,
    raceWeek: "race",
    currentPhase: "deload",
    raceRun: { distance: "marathon", targetDate: RACE },
  };
  const roll = () => {
    const week = localDateString(
      addLocalDays(parseLocalDate(state.liftWeekKey!), 7)
    );
    state = advanceWeek(state, "intermediate", week, null, {
      weekSchedule: schedule,
    });
  };
  const week = localWeekKey(parseLocalDate(plus(day)));
  while (state.liftWeekKey! < week) {
    roll();
    // The week the change comes in has had its first session.
    const sessions = state.liftWeekKey! < week ? liftDays : 1;
    for (let n = 0; n < sessions; n++) state = lift(state, saved);
  }
  return { input, full, schedule, state, saved, today: plus(day) };
}

/** Every session done for ten weeks more. */
function carryOn(
  from: ProgramState,
  schedule: ReturnType<typeof after>["schedule"]
) {
  let state = from;
  for (let week = 0; week < 10; week++) {
    for (let n = 0; n < 6; n++) state = lift(state, []);
    state = advanceWeek(
      state,
      "intermediate",
      localDateString(addLocalDays(parseLocalDate(state.liftWeekKey!), 7)),
      null,
      { weekSchedule: schedule }
    );
  }
  return state;
}

/** Each loaded leg lift's weight, the lightest slot it has. */
function legs(state: ProgramState): Map<string, number> {
  const out = new Map<string, number>();
  for (const day of state.workouts)
    for (const ex of day.exercises)
      if (loadsTheLegs(ex) && ex.weight >= 40)
        out.set(
          ex.exerciseId,
          Math.min(out.get(ex.exerciseId) ?? Infinity, planWeightOf(ex))
        );
  return out;
}

type Edit = (
  state: ProgramState,
  person: Pick<ReturnType<typeof after>, "input" | "schedule" | "today">
) => ProgramState;

const save =
  (over: Partial<PlanBuilderInput>): Edit =>
  (state, { input, today }) =>
    buildPlan({
      ...input,
      ...over,
      currentDate: today,
      existingState: state,
      preserveHistory: true,
      previousExperience: "intermediate",
      previousSessionMinutes: 45,
      previousLimits: { injuries: [], equipment: "full_gym" },
    } as PlanBuilderInput).programState;

function sent(
  state: ProgramState,
  command: { kind: string } & Record<string, unknown>
) {
  const done = new CommandSender("way-back").send(state, profile, command);
  if (!done.applied) throw new Error(JSON.stringify(done));
  return done.state;
}

const block =
  (focus: string): Edit =>
  (state, { today }) =>
    sent(state, {
      kind: "startTrainingBlock",
      focus,
      pace: "full",
      durationWeeks: 4,
      startDate: today,
    });

/** Train's Replace, as `replaceExerciseInDay` works it out and sends it. */
const replaceSquat: Edit = (start) => {
  let state = start;
  for (let index = 0; index < state.workouts.length; index++) {
    const day = state.workouts[index];
    const old = day.exercises.find((ex) => ex.exerciseId === "squat");
    if (!old || day.completed || day.skipped) continue;
    const own = weightAfterExerciseSwap(
      { ...old, weight: planWeightOf(old) },
      "leg-press",
      undefined
    );
    const loads = standInLoads(
      old,
      {
        exerciseId: "leg-press",
        reps: old.reps,
        movementCategory: own.movementCategory,
      },
      own.weight,
      false,
      "kg"
    );
    state = sent(state, {
      kind: "replaceExercise",
      ...workoutDayPrecondition(state, index),
      oldInstanceId: old.instanceId,
      replacementExerciseId: "leg-press",
      ...replacementLoads(loads),
    });
  }
  return state;
};

/** The week with none of it done yet: a session done keeps its lifts. */
const toDoAgain = (state: ProgramState): ProgramState => ({
  ...state,
  workouts: state.workouts.map((day) => ({
    ...day,
    completed: false,
    skipped: false,
  })),
});

/** Reset programme, or a new number of lift days in the weekly layout
 *  (`regenerateProgram`): lifts with no history are read from the last
 *  sessions saved, which these name nothing of. */
const startOver =
  (liftDays: number): Edit =>
  (state, { schedule, today }) => {
    const { workouts, splitType } = generateProgram(
      liftDays,
      resetToBaseSets(state.workouts),
      "general",
      { weightKg: 78, experience: "intermediate" } as never,
      schedule,
      "intermediate",
      45,
      undefined,
      undefined,
      undefined,
      (ex, reps) => climbingLoadFor(ex, reps, state.workouts)
    );
    return withKeptOnReset(
      state,
      {
        ...state,
        currentPhase: "base",
        raceWeek: undefined,
        raceRun: undefined,
        splitType,
        weekNumber: 1,
        workouts,
      },
      { today, schedule }
    );
  };

describe("a change to the plan in the weeks after a marathon", () => {
  it.each<[string, Edit]>([
    ["nothing", (state) => state],
    ["the days built again", save({ rebuildLiftDays: true })],
    ["a longer session", save({ sessionMinutes: 60 })],
    ["a day more", save({ liftDays: 4 })],
    ["a day fewer", save({ liftDays: 2 })],
    ["a new level", save({ experience: "advanced" })],
    ["a strength block", block("strength")],
    ["a muscle block", block("hypertrophy")],
    [
      "the squat replaced",
      (state, person) => replaceSquat(toDoAgain(state), person),
    ],
    ["the plan reset", startOver(3)],
    ["the plan reset with a day more", startOver(4)],
  ])("still climbs back to the old weights: %s", (_name, edit) => {
    for (const day of [2, 9, 15, 22, 30]) {
      const person = after(3, day);
      // The weights the same change gives the plan as it was before the race.
      const own = legs(edit(person.full, person));
      const end = legs(carryOn(edit(person.state, person), person.schedule));
      let compared = 0;
      for (const [id, weight] of own) {
        if (!end.has(id)) continue;
        compared++;
        expect(
          end.get(id),
          `${id}, changed on day ${day}`
        ).toBeGreaterThanOrEqual(weight);
      }
      expect(compared).toBeGreaterThan(1);
    }
  });

  it("puts a replacement's own weight behind the lighter one", () => {
    for (const day of [2, 9, 15, 22]) {
      const person = after(3, day);
      const press = (state: ProgramState) =>
        legs(replaceSquat(toDoAgain(state), person)).get("leg-press");
      expect(press(person.full)).toBeGreaterThan(0);
      expect(press(person.state), `day ${day}`).toBe(press(person.full));
    }
  });

  it("is lighter for as long as it was going to be, not at once at full weight", () => {
    const person = after(3, 15);
    const was = legs(person.full);
    for (const edit of [save({ liftDays: 4 }), replaceSquat, startOver(4)])
      for (const day of edit(person.state, person).workouts)
        for (const ex of day.exercises)
          if (loadsTheLegs(ex) && was.has(ex.exerciseId))
            expect(ex.weight, ex.exerciseId).toBeLessThan(
              was.get(ex.exerciseId)!
            );
  });
});

describe("a lift that comes back in the weeks after a marathon", () => {
  const race = { distance: "marathon", targetDate: RACE };
  const waiting = { raceGoal: race } as ProgramState["runPlan"];
  /** The marathon's place on the plan taken by the next race, which holds it
   *  behind (`raceBehindPlan`). */
  const nextBooked = {
    mode: "race_prep",
    raceGoal: { distance: "10k", targetDate: plus(70) },
    recoveryRace: race,
  } as unknown as ProgramState["runPlan"];
  /** A sore area or other kit from the second week, gone one week or two on:
   *  by the second a stand-in may have finished its own climb. */
  const away = ({
    over,
    runPlan,
    weeks,
  }: {
    over: Partial<PlanBuilderInput>;
    runPlan: ProgramState["runPlan"];
    weeks: number;
  }) => {
    const { input, full, state, schedule, saved, today } = after(3, 8);
    const limits = { injuries: [] as string[], equipment: "full_gym" };
    const saveOn = (from: ProgramState, day: string, now: object, was = {}) =>
      buildPlan({
        ...input,
        ...now,
        lastSets: lastSetsByExercise(saved),
        currentDate: day,
        existingState: from,
        preserveHistory: true,
        previousExperience: "intermediate",
        previousSessionMinutes: 45,
        previousLimits: { ...limits, ...was },
      } as PlanBuilderInput).programState;
    const during = saveOn(
      { ...toDoAgain(state), runPlan } as ProgramState,
      today,
      over,
      {}
    );
    let next: ProgramState = during;
    const clears = plus(8 + weeks * 7);
    for (let week = 1; week <= weeks; week++) {
      for (let n = 0; n < 3; n++) next = lift(next, saved);
      next = advanceWeek(next, "intermediate", plus(8 + week * 7), null, {
        weekSchedule: schedule,
      });
    }
    return {
      during,
      full,
      schedule,
      // A plan with a race on it holds the one behind there, never here.
      back: saveOn(
        { ...next, runPlan, recoveringFrom: undefined } as ProgramState,
        clears,
        {},
        over
      ),
    };
  };

  const reasons: [string, Partial<PlanBuilderInput>][] = [
    ["a sore lower back", { injuries: ["lower_back"] } as never],
    ["a sore knee", { injuries: ["knee"] } as never],
    ["home kit", { equipment: "home_gym" } as never],
  ];
  it.each(
    reasons.flatMap(([name, over]) =>
      [1, 2].flatMap((weeks) => [
        { name, over, weeks, next: "not booked", runPlan: waiting },
        { name, over, weeks, next: "booked", runPlan: nextBooked },
      ])
    )
  )("starts light: $name, weeks $weeks, next race $next", (person) => {
    const { during, full, back, schedule } = away(person);
    const own = legs(full);
    const had = new Set(
      during.workouts.flatMap((d) => d.exercises.map((ex) => ex.exerciseId))
    );
    expect(back.raceWeek).not.toBe("back");
    const returned = back.workouts
      .flatMap((day) => day.exercises)
      .filter((ex) => own.has(ex.exerciseId) && !had.has(ex.exerciseId));
    expect(returned.length).toBeGreaterThan(0);
    for (const ex of returned) {
      const weight = own.get(ex.exerciseId)!;
      expect(ex.weight, ex.exerciseId).toBeLessThan(weight);
      expect(ex.weight, ex.exerciseId).toBeGreaterThanOrEqual(weight * 0.85);
      expect(ex.lowered, ex.exerciseId).toMatchObject({ rested: "race" });
    }
    const end = legs(carryOn(back, schedule));
    for (const { exerciseId } of returned)
      expect(end.get(exerciseId), exerciseId).toBeGreaterThanOrEqual(
        own.get(exerciseId)!
      );
  });
});

describe("a swap put in the plan at Finish in the weeks after a marathon", () => {
  /** The squat swapped for the leg press three sessions running from `day`,
   *  and the plan changed at the third, as Finish asks (`swapRuns.ts`). */
  const swapped = (day: number) => {
    const person = after(3, day);
    const { schedule, saved } = person;
    let state = person.state;
    let own = 0;
    for (let done = 0, tries = 0; done < 3 && tries < 20; tries++) {
      let at = state.workouts.findIndex((d) => !d.completed && !d.skipped);
      if (at < 0) {
        const monday = parseLocalDate(state.liftWeekKey!);
        state = advanceWeek(
          state,
          "intermediate",
          localDateString(addLocalDays(monday, 7)),
          null,
          { weekSchedule: schedule }
        );
        at = 0;
      }
      const planned = state.workouts[at].exercises;
      const index = planned.findIndex((ex) => ex.exerciseId === "squat");
      if (index < 0) {
        state = lift(state, saved);
        continue;
      }
      done += 1;
      const stand = swappedForToday(planned[index], "leg-press", {
        lastSets: lastSetsByExercise(saved)
          .get("leg-press")
          ?.map((set) => ({ ...set, weight: set.weightKg })),
      });
      own = planWeightOf(stand);
      const exercises = planned.map((ex, i) => (i === index ? stand : ex));
      state = lift(state, saved, {
        prescription: {
          exercises,
          progressionBaseline: planned,
          swaps: [{ index, keep: done === 3 }],
        },
        setLogs: exercises.map((ex) =>
          Array.from({ length: ex.sets }, () => ({
            weight: ex.weight,
            reps: ex.reps,
            completed: true,
          }))
        ),
      });
    }
    return { state, schedule, own };
  };

  it.each([1, 8, 15])("climbs to its own weight: from day %i", (day) => {
    const { state, schedule, own } = swapped(day);
    const kept = state.workouts
      .flatMap((d) => d.exercises)
      .filter((ex) => ex.exerciseId === "leg-press");
    expect(kept.length).toBeGreaterThan(0);
    // The lighter weight it was lifted at that day is not its own.
    expect(own).toBeGreaterThan(0);
    const end = legs(carryOn(state, schedule)).get("leg-press");
    expect(end).toBeGreaterThanOrEqual(own);
  });
});

describe("a session on the way back from a marathon", () => {
  it("is saved with the lift's own weight at every step", () => {
    const { full, saved } = after(3, 30);
    const own = legs(full);
    let climbing = 0;
    for (const { exercises } of saved)
      for (const ex of exercises) {
        const weight = own.get(ex.exerciseId);
        if (weight === undefined) continue;
        const lifted = ex.sets[0].weightKg;
        if (lifted >= weight) continue;
        if (ex.lighterThan?.climbing) climbing++;
        expect(ex.lighterThan?.weightKg, `${ex.exerciseId} at ${lifted}`).toBe(
          weight
        );
      }
    expect(climbing).toBeGreaterThan(5);
  });

  it("starts an added lift, and a plan's first weights, from it", () => {
    const { full, saved } = after(3, 16);
    const squat = legs(full).get("squat")!;
    const last = lastSetsByExercise(saved);
    const sets = last.get("squat")!;
    expect(sets[0].weightKg).toBeLessThan(squat);
    expect(
      fullLoadOf(sets.map((s) => ({ ...s, weight: s.weightKg })))?.weight
    ).toBe(squat);
    const { reps } = sets[0];
    expect(addedLiftWeight("squat", { lastSets: last, reps } as never)).toBe(
      squat
    );
    const fresh = full.workouts.map((day) => ({
      ...day,
      exercises: day.exercises.map((ex) => ({ ...ex, weight: 40 })),
    }));
    const squats = withLastLoads(fresh, last)
      .flatMap((day) => day.exercises)
      .filter((ex) => ex.exerciseId === "squat");
    expect(squats[0].weight).toBe(squat);
  });
});

describe("another race on the way back from a marathon", () => {
  it("takes its cuts from the old weights, not from part of the way up", () => {
    const { full, state } = after(3, 22);
    const own = legs(full);
    const climbing = toDoAgain(state).workouts;
    const each = (
      workouts: ProgramState["workouts"],
      check: (was: number, ex: ProgramExercise) => void
    ) => {
      let checked = 0;
      for (const ex of workouts.flatMap((day) => day.exercises)) {
        const was = own.get(ex.exerciseId);
        if (was === undefined || !loadsTheLegs(ex)) continue;
        checked++;
        check(was, ex);
      }
      expect(checked).toBeGreaterThan(1);
    };
    each(
      climbing.map((day) => withLightLegs(day, false, "kg")),
      (was, ex) => {
        expect(Math.abs(ex.weight - was / 2), ex.exerciseId).toBeLessThan(2.6);
      }
    );
    each(legsBackIn(climbing, false, "kg"), (was, ex) => {
      expect(ex.lowered?.from, ex.exerciseId).toBe(was);
      expect(ex.weight, ex.exerciseId).toBeGreaterThanOrEqual(was * 0.87);
      expect(ex.weight, ex.exerciseId).toBeLessThan(was);
    });
  });
});

describe("the way back without automatic steps", () => {
  const climbs = (
    change: (state: ProgramState) => ProgramState,
    over: Parameters<typeof lift>[2],
    share: number
  ) => {
    const { full, state: start, schedule } = after(3, 8);
    let state = change(start);
    for (let week = 0; week < 8; week++) {
      for (let n = 0; n < 3; n++) state = lift(state, [], over, share);
      state = advanceWeek(
        state,
        "intermediate",
        localDateString(addLocalDays(parseLocalDate(state.liftWeekKey!), 7)),
        null,
        { weekSchedule: schedule }
      );
    }
    const own = legs(full);
    const end = state.workouts.flatMap((day) =>
      day.exercises.filter((ex) => loadsTheLegs(ex) && own.has(ex.exerciseId))
    );
    expect(end.length).toBeGreaterThan(1);
    return end.map((ex) => [ex.exerciseId, ex.weight, own.get(ex.exerciseId)]);
  };

  it("ends at the old weight for someone who takes every session easier", () => {
    const end = climbs((s) => s, { sessionVariant: "easier_today" }, 0.9);
    for (const [id, weight, own] of end) expect(weight, String(id)).toBe(own);
  });

  it("ends there with automatic progression off", () => {
    const off = (state: ProgramState) => ({
      ...state,
      settings: { ...state.settings!, autoProgression: false },
    });
    for (const [id, weight, own] of climbs(off, {}, 1))
      expect(weight, String(id)).toBe(own);
  });
});
