/**
 * What a person can say, do and change around a race, and the lifts they get
 * for it, day by day as the app and the server open the plan:
 *
 * - the week after is a light one exactly when the race was run, or nobody
 *   had said otherwise by its Monday, and stays so to its end, whatever is
 *   built again in it;
 * - every leg lift is back at its own weight in the weeks promised;
 * - nothing the person did or skipped comes back to do.
 */
import { createRequire } from "node:module";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { liftWorkoutExercises } from "@/lib/liftCompletion";
import { assertProperty } from "@/test/property";
import { CommandSender } from "@/test/sim/commands";
import { legFreeDays, liftDatesOf } from "../afterRace";
import { climbingLoadFor, lastLoadFor } from "../carriedLoads";
import { loadsTheLegs } from "../easierToday";
import { planWeightOf } from "../fullLoad";
import { lastSetsByExercise } from "../lastSets";
import type { DatedRun } from "../layoffDetection";
import { loadGridFor } from "../loadSteps";
import {
  buildPlan,
  weekStartedOver,
  type PlanBuilderInput,
} from "../planBuilder";
import { workoutDayPrecondition } from "../programCommandPrecondition";
import { generateProgram, resetToBaseSets } from "../programEngine";
import type {
  ProgramExercise,
  ProgramState,
  ScheduledRunDay,
} from "../programTypes";
import { raceRestSkips } from "../raceRest";
import { applySessionProgression } from "../sessionCompletion";
import { swappedForToday } from "../sessionSwap";
import { replacementLoads, standInLoads } from "../standInLoads";
import { weightAfterExerciseSwap } from "../startingLoads";
import { rollLiftWeeks, rollRunWeeks } from "../weekRollover";

const { decideReconciliationActions, decideRecoveryEntry } = createRequire(
  import.meta.url
)("../../../../functions/lib/raceReconciliation") as {
  decideReconciliationActions: (
    profile: unknown,
    state: unknown,
    runs: readonly unknown[],
    nowMs: number
  ) => {
    payload: Partial<ProgramState> | null;
    profilePayload: Partial<UserProfile> | null;
  };
  decideRecoveryEntry: (
    profile: unknown,
    state: unknown,
    run: unknown
  ) => { write: boolean; payload?: Partial<ProgramState> };
};

/** The Monday of race week. */
const RACE_WEEK = "2027-04-12";
const plus = (day: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(day), days));
const AFTER = plus(RACE_WEEK, 7);

const DISTANCES = ["half", "marathon"] as const;
const RACE_DAYS = ["Saturday", "Sunday"] as const;
/** What is said of the race before it, or on the day. */
const SAID = [
  "nothing",
  "not running it",
  "race moved",
  "race skipped in settings",
  "not running it, said two days after",
] as const;
/** The race's run: saved that day, on the Tuesday after, or never. */
const RAN = ["saved in time", "saved late", "never saved"] as const;
const CHANGES = [
  "nothing",
  "reset",
  "a lift day more",
  "a lift day fewer",
  "replace",
  "swap for today",
] as const;

interface Life {
  distance: (typeof DISTANCES)[number];
  raceDay: (typeof RACE_DAYS)[number];
  said: (typeof SAID)[number];
  ran: (typeof RAN)[number];
  change: (typeof CHANGES)[number];
  /** Days from race week's Monday to the change. */
  changedOn: number;
  /** Whether the run is as long as the race, so the server takes it for the
   *  race. A shorter one says nothing of it. */
  matched: boolean;
  /** A session of the week after skipped by hand on the Monday. */
  skips: boolean;
}

/** Taken off the plan, so a run that day is only a run. */
const isOffThePlan = ({ said }: Life) =>
  said === "race moved" || said === "race skipped in settings";
const wasRun = (life: Life) =>
  life.ran !== "never saved" && life.matched && !isOffThePlan(life);
/** Whether the plan has it as not run on the Monday after. */
const isNotRunByMonday = (life: Life) =>
  isOffThePlan(life) ||
  (life.said === "not running it" &&
    !(wasRun(life) && life.ran === "saved in time"));

const runSavedOn = ({ ran }: Life, race: string) =>
  ran === "saved in time"
    ? race
    : ran === "saved late"
      ? plus(race, race < plus(RACE_WEEK, 6) ? 3 : 2)
      : null;
const isRunSavedBy = (life: Life, race: string, day: string) => {
  const on = runSavedOn(life, race);
  return on !== null && on <= day;
};

const NOTHING_YET = new Map<string, ReturnType<typeof setUp>>();

/** A plan some months in, on the Monday two weeks before race week. */
function setUp(distance: Life["distance"], race: string) {
  const input = {
    primaryGoal: "general",
    experience: "intermediate",
    nutritionPhase: "recomp",
    bodyweightKg: 78,
    liftDays: 3,
    equipment: "full_gym",
    sessionMinutes: 60,
    runMode: "race_prep",
    weeklyRunDays: 3,
    raceGoal: { distance, targetDate: race },
    injuries: [],
    currentDate: plus(RACE_WEEK, -12 * 7),
    preserveHistory: false,
  } as unknown as PlanBuilderInput;
  const built = buildPlan(input);
  const profile = {
    uid: "u1",
    ...built.profileUpdates,
    weekSchedule: built.weekSchedule,
    runMode: "race_prep",
    raceGoal: input.raceGoal,
    experience: "intermediate",
    primaryGoal: "general",
    weightKg: 78,
    weeklyWorkoutsTarget: 3,
    weeklyRunDaysTarget: 3,
  } as unknown as UserProfile;
  const trained: ProgramState = {
    ...built.programState,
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
              date: plus(RACE_WEEK, -15 * 7),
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
  return { input, profile, state: trained };
}

const legsOf = (state: Pick<ProgramState, "workouts">) =>
  state.workouts.flatMap((day, index) =>
    day.exercises
      .filter((ex) => loadsTheLegs(ex) && planWeightOf(ex) >= 40)
      .map((ex) => ({ ex, day, index }))
  );
const at = (ex: ProgramExercise) =>
  `${ex.exerciseId} ${ex.weight} of ${planWeightOf(ex)}`;

/** The app and the server, one day at a time. */
function live(life: Life) {
  const race = plus(RACE_WEEK, life.raceDay === "Saturday" ? 5 : 6);
  const key = `${life.distance} ${race}`;
  if (!NOTHING_YET.has(key)) NOTHING_YET.set(key, setUp(life.distance, race));
  const start = NOTHING_YET.get(key)!;
  let { input, profile, state } = start;
  let runs: DatedRun[] = [];
  /** The workouts saved, newest first. */
  const saved: Parameters<typeof lastSetsByExercise>[0][number][] = [];
  const schedule = () => profile.weekSchedule!;
  const send = (command: { kind: string } & Record<string, unknown>) => {
    const done = new CommandSender("around-race").send(state, profile, command);
    if (!done.applied) throw new Error(JSON.stringify(done));
    state = done.state;
  };
  const save = (today: string, over: Partial<PlanBuilderInput>) => {
    input = {
      ...input,
      runMode: profile.runMode ?? "freeform",
      raceGoal: profile.raceGoal ?? undefined,
      ...over,
    } as PlanBuilderInput;
    const out = buildPlan({
      ...input,
      currentDate: today,
      existingState: state,
      preserveHistory: true,
      recentRuns: runs,
      lastSets: lastSetsByExercise(saved),
      previousExperience: "intermediate",
      previousSessionMinutes: 60,
      previousLimits: { injuries: [], equipment: "full_gym" },
    } as PlanBuilderInput);
    state = out.programState;
    profile = {
      ...profile,
      weekSchedule: out.weekSchedule,
      runMode: input.runMode,
      raceGoal: input.raceGoal,
    } as UserProfile;
  };
  const markRace = (status: ScheduledRunDay["status"]) => {
    // Logged, the race has left the week for the recovery's runs.
    if (life.ran === "never saved")
      expect(state.runDays?.some((run) => run.date === race)).toBe(true);
    state = {
      ...state,
      runDays: state.runDays!.map((run) =>
        run.type === "race" && run.date === race ? { ...run, status } : run
      ),
    };
  };

  const WEDNESDAY = plus(RACE_WEEK, 2);
  const sayOn = (today: string) => {
    if (today === WEDNESDAY) {
      if (life.said === "not running it") markRace("skipped");
      if (life.said === "race moved")
        save(today, {
          raceGoal: {
            distance: life.distance,
            targetDate: plus(race, 10 * 7),
          },
        } as Partial<PlanBuilderInput>);
      if (life.said === "race skipped in settings")
        save(today, { runMode: "freeform", raceGoal: undefined });
    }
    if (
      today === plus(race, 2) &&
      life.said === "not running it, said two days after"
    )
      markRace("skipped");
  };

  const theRun = {
    date: race,
    distance:
      (life.distance === "half" ? 21_300 : 42_400) * (life.matched ? 1 : 0.4),
    duration: 14_400,
    status: "completed",
    actualTemplateId: `${life.distance}_race`,
    templateId: `${life.distance}_race`,
  } as unknown as DatedRun;
  const runOn = (today: string) => {
    if (today === runSavedOn(life, race)) {
      runs = [...runs, theRun];
      const { write, payload } = decideRecoveryEntry(profile, state, theRun);
      if (write) state = { ...state, ...payload };
    }
    const { payload, profilePayload } = decideReconciliationActions(
      profile,
      state,
      runs.filter((run) => run.date === race),
      Date.parse(`${today}T04:00:00Z`)
    );
    if (payload) state = { ...state, ...payload } as ProgramState;
    if (profilePayload) profile = { ...profile, ...profilePayload };
  };

  /** The plan as the app opens it: the rollovers, the days a race rests. */
  const open = (today: string) => {
    const week = localWeekKey(parseLocalDate(today));
    state = rollRunWeeks(state, profile, today, "none", runs).state;
    state = rollLiftWeeks(state, profile, week).state;
    expect(state.liftWeekKey).toBe(week);
    for (const index of raceRestSkips(state, today)) skip(index);
  };
  const skip = (index: number) => {
    state = {
      ...state,
      workouts: state.workouts.map((day, i) =>
        i === index ? { ...day, skipped: true } : day
      ),
    };
  };

  const legPress = (ex: ProgramExercise) =>
    weightAfterExerciseSwap(
      { ...ex, weight: planWeightOf(ex) },
      "leg-press",
      undefined
    );
  const nextUp = () =>
    state.workouts.findIndex((day) => !day.completed && !day.skipped);
  /** Train's Replace, on the first session still to do with a squat. */
  const replace = () => {
    const index = state.workouts.findIndex(
      (day) =>
        !day.completed &&
        !day.skipped &&
        day.exercises.some((ex) => ex.exerciseId === "squat")
    );
    if (index < 0) return;
    const old = state.workouts[index].exercises.find(
      (ex) => ex.exerciseId === "squat"
    )!;
    const own = legPress(old);
    send({
      kind: "replaceExercise",
      ...workoutDayPrecondition(state, index),
      oldInstanceId: old.instanceId,
      replacementExerciseId: "leg-press",
      ...replacementLoads(
        standInLoads(
          old,
          {
            exerciseId: "leg-press",
            reps: old.reps,
            movementCategory: own.movementCategory,
          },
          own.weight,
          false,
          "kg"
        )
      ),
    });
  };
  const reset = (today: string) => {
    const { workouts: built, splitType } = generateProgram(
      3,
      resetToBaseSets(state.workouts),
      "general",
      { weightKg: 78, experience: "intermediate" } as never,
      schedule(),
      "intermediate",
      60,
      undefined,
      undefined,
      undefined,
      (ex, reps) =>
        climbingLoadFor(ex, reps, state.workouts) ??
        lastLoadFor(ex, reps, lastSetsByExercise(saved))
    );
    const { raceWeek: _week, raceRun: _run, ...rest } = state;
    state = {
      ...rest,
      ...weekStartedOver(state, built, schedule(), today),
      splitType,
      weekNumber: 1,
      weekHistory: [],
      liftWeekKey: localWeekKey(parseLocalDate(today)),
    };
  };
  const changeOn = (today: string) => {
    if (today !== plus(RACE_WEEK, life.changedOn)) return;
    if (life.change === "reset") reset(today);
    if (life.change === "a lift day more") save(today, { liftDays: 4 });
    if (life.change === "a lift day fewer") save(today, { liftDays: 2 });
    if (life.change === "replace") replace();
  };

  /** The day's session, every set of it. */
  const lift = (today: string) => {
    const week = localWeekKey(parseLocalDate(today));
    const index = nextUp();
    if (index < 0 || !liftDatesOf(week, schedule()).includes(today)) return;
    const planned = state.workouts[index].exercises;
    const isSwapped =
      life.change === "swap for today" && today >= plus(RACE_WEEK, 7);
    const exercises = planned.map((ex) =>
      isSwapped && today < plus(AFTER, 7) && ex.exerciseId === "squat"
        ? swappedForToday(ex, "leg-press", {
            lastSets: lastSetsByExercise(saved)
              .get("leg-press")
              ?.map(({ weightKg, ...set }) => ({ ...set, weight: weightKg })),
          })
        : ex
    );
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
      completionId: today,
      date: today,
      prescription: { exercises, progressionBaseline: planned },
      setLogs,
    });
    state = {
      ...next,
      workouts: next.workouts.map((day, i) =>
        i === index ? { ...day, completed: true } : day
      ),
    };
  };

  return {
    race,
    state: () => state,
    schedule,
    skipNext: () => skip(nextUp()),
    /** Up to and including `last`, from the day after the last one lived. */
    days(
      from: string,
      last: string,
      look?: (today: string, when: "opened" | "end") => void
    ) {
      for (let today = from; today <= last; today = plus(today, 1)) {
        runOn(today);
        open(today);
        sayOn(today);
        open(today);
        changeOn(today);
        look?.(today, "opened");
        // A session skipped by hand is that day's.
        if (!(life.skips && today === AFTER)) lift(today);
        look?.(today, "end");
      }
    },
  };
}

/** The sessions of a week the person has dealt with. */
const dealtWith = (state: ProgramState) => ({
  done: state.workouts.filter((day) => day.completed).length,
  skipped: state.workouts.filter((day) => day.skipped && !day.completed).length,
});

/** A life lived from two weeks out to eight after, and what holds in it. */
function check(life: Life) {
  const lived = live(life);
  const said = JSON.stringify(life);
  const start = plus(RACE_WEEK, -12 * 7);
  lived.days(start, plus(RACE_WEEK, -8));
  // Each leg lift's own weight, as the last week before the taper left it.
  const own = new Map<string, number>();
  for (const { ex } of legsOf(lived.state()))
    own.set(
      ex.exerciseId,
      Math.min(own.get(ex.exerciseId) ?? Infinity, planWeightOf(ex))
    );
  const stillOwn = (id: string) => own.get(id) ?? 0;

  lived.days(plus(RACE_WEEK, -7), plus(AFTER, -1));

  // The week after, day by day.
  let before = { done: 0, skipped: 0 };
  let light = 0;
  const isLight = !isNotRunByMonday(life);
  const lastFree = plus(lived.race, legFreeDays(life.distance));
  lived.days(AFTER, plus(AFTER, 6), (today, when) => {
    const state = lived.state();
    if (today === AFTER && when === "opened" && life.skips) {
      lived.skipNext();
      before = dealtWith(lived.state());
      return;
    }
    // Reset programme starts the week's sessions again, as it says.
    const restarted =
      life.change === "reset" && today === plus(RACE_WEEK, life.changedOn);
    const now = dealtWith(state);
    if (!restarted && life.change.startsWith("a lift day")) {
      // Days built again hold as many done or skipped as they have room for.
      expect(now.done + now.skipped, `${said} ${today}`).toBeGreaterThanOrEqual(
        Math.min(before.done + before.skipped, state.workouts.length)
      );
    } else if (!restarted) {
      expect(now.done, `${said} ${today}`).toBeGreaterThanOrEqual(before.done);
      expect(now.skipped, `${said} ${today}`).toBe(before.skipped);
    }
    before = now;
    if (when === "end") return;

    expect(state.raceWeek === "after", `${said} on ${today}`).toBe(isLight);
    expect(state.currentPhase === "deload", `${said} on ${today}`).toBe(
      isLight
    );
    // Said by hand to be not run, a week built again since has the weights of
    // any other lighter week: a heavy lift is a step down in one.
    const saidOn = plus(lived.race, 2);
    const changedOn = plus(RACE_WEEK, life.changedOn);
    const isGivenBack =
      life.said === "not running it, said two days after" &&
      (life.change === "reset" || life.change.startsWith("a lift day")) &&
      changedOn >= saidOn &&
      changedOn <= today &&
      !(wasRun(life) && isRunSavedBy(life, lived.race, changedOn));
    // The day after a save in Settings is read with the days it built.
    const toDo = legsOf(state).filter(
      ({ day }) => !day.completed && !day.skipped
    );
    const left = state.workouts.flatMap((day, i) =>
      day.completed || day.skipped ? [] : [i]
    );
    const dates = liftDatesOf(AFTER, lived.schedule()).filter(
      (d) => d >= today
    );
    for (const { ex, index } of toDo) {
      const name = `${said} on ${today}: ${at(ex)}`;
      if (isGivenBack) {
        expect(ex.weight, name).toBeGreaterThan(planWeightOf(ex) * 0.95);
        continue;
      }
      if (!isLight) {
        expect(ex.weight, name).toBeGreaterThanOrEqual(stillOwn(ex.exerciseId));
        expect(ex.sets, name).toBeGreaterThanOrEqual(ex.baseSets ?? 0);
        continue;
      }
      const date = dates[left.indexOf(index)];
      if (date && date <= lastFree) {
        light++;
        expect(ex.weight, name).toBeLessThanOrEqual(
          loadGridFor(ex.exerciseId, false, "kg").above(planWeightOf(ex) / 2)
        );
      } else if (life.distance === "marathon")
        expect(ex.weight, name).toBeLessThan(planWeightOf(ex));
    }
  });

  // The weeks promised: at once with no race run and after a half, and half
  // of what is left a session from the second week on after a marathon.
  // Where nobody said anything and the server found no run, the second week is
  // the plan's own.
  const isBackSlowly = life.distance === "marathon" && wasRun(life) && isLight;
  const second = plus(AFTER, 7);
  lived.days(second, plus(second, 6), (today) =>
    expect(lived.state().raceWeek, `${said} on ${today}`).toBe(
      isBackSlowly ? "back" : undefined
    )
  );
  // Three sessions for the heaviest here, one lighter week among them, or two
  // where a reset has started the count of weeks again.
  const weeks = isBackSlowly ? (life.change === "reset" ? 6 : 5) : 1;
  if (weeks > 1) lived.days(plus(second, 7), plus(second, weeks * 7 - 1));
  const end = legsOf(lived.state());
  for (const { ex } of end)
    expect(
      ex.weight,
      `${said}, ${weeks} weeks on: ${at(ex)}`
    ).toBeGreaterThanOrEqual(stillOwn(ex.exerciseId));
  expect(end.length).toBeGreaterThan(2);
  return { light };
}

const plain = {
  change: "nothing",
  changedOn: 0,
  matched: true,
  skips: false,
} as const;

describe("the lifts around a race", () => {
  describe.each(DISTANCES)("a %s", (distance) => {
    it.each(RACE_DAYS)(
      "on a %s, whatever is said and saved",
      (raceDay) => {
        let light = 0;
        for (const said of SAID)
          for (const ran of RAN)
            light += check({ distance, raceDay, said, ran, ...plain }).light;
        // Not vacuous.
        expect(light).toBeGreaterThan(10);
      },
      60_000
    );
  });

  it("whatever else is changed around it", () => {
    const seen = new Set<string>();
    assertProperty(
      fc.property(
        fc.record({
          distance: fc.constantFrom(...DISTANCES),
          raceDay: fc.constantFrom(...RACE_DAYS),
          said: fc.constantFrom(...SAID),
          ran: fc.constantFrom(...RAN),
          change: fc.constantFrom(...CHANGES),
          changedOn: fc.integer({ min: 0, max: 19 }),
          matched: fc.boolean(),
          skips: fc.boolean(),
        }),
        (life: Life) => {
          check(life);
          seen.add(life.change).add(life.said);
        }
      )
    );
    expect(seen.size).toBeGreaterThan(CHANGES.length + SAID.length - 4);
  }, 60_000);
});
