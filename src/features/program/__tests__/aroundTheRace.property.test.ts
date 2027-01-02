/**
 * What a person can say, do and change around a race, and the lifts they get
 * for it, day by day as the app and the server open the plan. Two batches
 * each had a rule for "was this race run?" and for what a reset keeps, and
 * agreed on most of it. One rule now answers every row here
 * (`raceVerdict`, `withKeptOnReset`):
 *
 * - the legs are light in the week after exactly when the race was run, or
 *   nobody said otherwise;
 * - it stays so to its end, whatever is built again in it, unless the answer
 *   changes;
 * - every leg lift is back at its own weight in the weeks promised,
 *   allowing for weeks where pain held the progression;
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
import { weekAsRaceSaid } from "../lateRace";
import type { DatedRun } from "../layoffDetection";
import { loadGridFor } from "../loadSteps";
import { legWork } from "../painAdjustedLift";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { workoutDayPrecondition } from "../programCommandPrecondition";
import { generateProgram, resetToBaseSets } from "../programEngine";
import type {
  ProgramExercise,
  ProgramState,
  ScheduledRunDay,
} from "../programTypes";
import { raceRestSkips } from "../raceRest";
import { withKeptOnReset } from "../resetKeeps";
import { changedPause } from "../runPauseChange";
import { applySessionProgression } from "../sessionCompletion";
import { sessionDayContext, sessionDayFor } from "../sessionDay";
import { swappedForToday } from "../sessionSwap";
import { replacementLoads, standInLoads } from "../standInLoads";
import { weightAfterExerciseSwap } from "../startingLoads";
import { RACE_LET_GO, rollLiftWeeks, rollRunWeeks } from "../weekRollover";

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
  "run it easy",
  "hurts",
  "hurts, easy running is fine",
  "ill",
  "run and walk steps",
  "race moved",
  "race skipped in settings",
  "hurts, said on race day",
  "not running it, said two days after",
] as const;
/** The race's run: saved that day, on the Tuesday after, or never. */
const RAN = ["saved in time", "saved late", "never saved"] as const;
/** What the run is: one the server matches to the race, as long but taken for
 *  some other run that day, or well short of it, which the server takes for no
 *  race. A run that day is a race run to the plan, whichever it is
 *  (`raceVerdict`): someone who stopped short of the finish needs the light
 *  week too. */
const RUNS = ["the race", "not matched", "well short of it"] as const;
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
  run: (typeof RUNS)[number];
  /** A session of the week after skipped by hand on the Monday. */
  skips: boolean;
}

/** Whether that is a race not run, in words. */
const saidNotRun = ({ said }: Life) =>
  [
    "not running it",
    "hurts",
    "ill",
    "run and walk steps",
    "race moved",
    "race skipped in settings",
    "not running it, said two days after",
  ].includes(said);
/** Taken off the plan, so a run that day is only a run. */
const isOffThePlan = ({ said }: Life) =>
  said === "race moved" || said === "race skipped in settings";
const wasRun = (life: Life) =>
  life.ran !== "never saved" && !isOffThePlan(life);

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
  const pause = (
    today: string,
    kind: "stopped" | "sore" | "ill" | "ladder"
  ) => {
    state = changedPause(
      state,
      profile,
      { kind: "pause", pause: kind },
      { today, recentLayoff: "none", recentRuns: runs }
    )!;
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

  /** Monday, two weeks before race week, for what is said that early. */
  const EARLY = plus(RACE_WEEK, -7);
  const WEDNESDAY = plus(RACE_WEEK, 2);
  const sayOn = (today: string) => {
    if (today === EARLY) {
      if (life.said === "hurts") pause(today, "stopped");
      if (life.said === "ill") pause(today, "ill");
      if (life.said === "run and walk steps") pause(today, "ladder");
      if (life.said === "hurts, easy running is fine") pause(today, "sore");
    }
    if (today === WEDNESDAY) {
      if (life.said === "not running it") markRace("skipped");
      if (life.said === "run it easy") state = { ...state, easyRaceOn: race };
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
    if (today === race && life.said === "hurts, said on race day")
      pause(today, "stopped");
    if (
      today === plus(race, 2) &&
      life.said === "not running it, said two days after"
    )
      markRace("skipped");
  };

  const theRun = {
    date: race,
    distance:
      (life.distance === "half" ? 21_300 : 42_400) *
      (life.run === "well short of it" ? 0.4 : 1),
    duration: 14_400,
    ...(life.run !== "not matched"
      ? {
          status: "completed",
          actualTemplateId: `${life.distance}_race`,
          templateId: `${life.distance}_race`,
        }
      : {}),
  } as unknown as DatedRun;
  const runOn = (today: string) => {
    const savedOn =
      life.ran === "saved in time"
        ? race
        : life.ran === "saved late"
          ? plus(race, race < plus(RACE_WEEK, 6) ? 3 : 2)
          : null;
    if (today === savedOn) {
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

  /** The plan as the app opens it: the rollovers, a race's answer since. */
  const open = (today: string) => {
    const week = localWeekKey(parseLocalDate(today));
    const rolled = rollRunWeeks(state, profile, today, "none", runs);
    state = rolled.state;
    // A race the rollover lets go leaves the profile in the same write.
    if (rolled.isRaceLetGo) profile = { ...profile, ...RACE_LET_GO };
    state = rollLiftWeeks(state, profile, week, runs).state;
    state = weekAsRaceSaid(state, runs, today, schedule()) ?? state;
    // The same day again writes nothing.
    expect(weekAsRaceSaid(state, runs, today, schedule())).toBeNull();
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
    const { workouts, splitType } = generateProgram(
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
    const {
      raceWeek: _week,
      raceRun: _run,
      raceUnrun: _unrun,
      easyRaceOn: _easy,
      ...rest
    } = state;
    state = withKeptOnReset(
      state,
      { ...rest, currentPhase: "base", splitType, weekNumber: 1, workouts },
      { today, schedule: schedule(), recentRuns: runs }
    );
  };
  const changeOn = (today: string) => {
    if (today !== plus(RACE_WEEK, life.changedOn)) return;
    if (life.change === "reset") reset(today);
    if (life.change === "a lift day more") save(today, { liftDays: 4 });
    if (life.change === "a lift day fewer") save(today, { liftDays: 2 });
    if (life.change === "replace") replace();
  };

  /** A pain-adjusted session freezes the leg progression. It cannot
   *  count as a session climbing back from the race. */
  const heldWeeks = new Set<string>();
  /** The day's session, every set of it. */
  const lift = (today: string) => {
    const week = localWeekKey(parseLocalDate(today));
    const index = nextUp();
    if (index < 0 || !liftDatesOf(week, schedule()).includes(today)) return;
    const day = state.workouts[index];
    const planned = day.exercises;
    const context = sessionDayContext(state, profile);
    const offered = sessionDayFor(day, index, "full", context);
    const isSwapped =
      life.change === "swap for today" && today >= plus(RACE_WEEK, 7);
    const exercises = offered.exercises.map((ex) =>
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
    if (context.legCaution) {
      for (const [slot, ex] of planned.entries()) {
        if (!legWork(ex)) continue;
        expect(offered.exercises[slot].weight).toBeLessThanOrEqual(ex.weight);
        const after = next.workouts[index].exercises[slot];
        expect(after.weight).toBe(ex.weight);
        expect(planWeightOf(after)).toBe(planWeightOf(ex));
        if (week > AFTER) heldWeeks.add(week);
      }
    }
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
    heldWeeks,
    better(today: string) {
      if (!sessionDayContext(state, profile).legCaution) return;
      const next = changedPause(
        state,
        profile,
        { kind: "better" },
        {
          today,
          recentLayoff: "none",
          recentRuns: runs,
        }
      );
      if (!next) throw new Error(`Could not end the pause on ${today}`);
      expect(next.runPlan?.pause).toBeUndefined();
      state = next;
    },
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

/** A life lived from the start of the plan through its return after the race. */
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
  let heavyBeforeTheRunWasSaved = false;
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

    const isRunKnown =
      life.ran === "saved in time" ||
      today >= plus(lived.race, life.raceDay === "Saturday" ? 3 : 2);
    const isSaidYet =
      life.said !== "not running it, said two days after" ||
      today > plus(lived.race, 1);
    const isLight =
      (wasRun(life) && isRunKnown) || !(saidNotRun(life) && isSaidYet);
    expect(state.raceWeek === "after", `${said} on ${today}`).toBe(isLight);
    expect(state.currentPhase === "deload", `${said} on ${today}`).toBe(
      isLight
    );
    if (!isLight && wasRun(life)) heavyBeforeTheRunWasSaved = true;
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
  const isBackSlowly = life.distance === "marathon" && wasRun(life);
  const second = plus(AFTER, 7);
  const isOwn = (when: string) => {
    for (const { ex } of legsOf(lived.state()))
      expect(ex.weight, `${said}, ${when}: ${at(ex)}`).toBeGreaterThanOrEqual(
        stillOwn(ex.exerciseId)
      );
  };
  lived.days(second, plus(second, 6), (today, when) => {
    expect(lived.state().raceWeek, `${said} on ${today}`).toBe(
      isBackSlowly ? "back" : undefined
    );
    if (today === second && when === "opened" && !isBackSlowly)
      isOwn("the second Monday");
  });
  // Three sessions for the heaviest here, one lighter week among them, or two
  // where a reset has started the count of weeks again.
  const weeks = isBackSlowly ? (life.change === "reset" ? 6 : 5) : 1;
  if (weeks > 1) lived.days(plus(second, 7), plus(second, weeks * 7 - 1));
  if (isBackSlowly && lived.heldWeeks.size > 0) {
    // The race's original target must still be there, even when every
    // session of the return was held. Once better, the same number of
    // unrestricted weeks must get the actual working weights back too.
    for (const { ex } of legsOf(lived.state()))
      expect(
        planWeightOf(ex),
        `${said}, held: ${at(ex)}`
      ).toBeGreaterThanOrEqual(stillOwn(ex.exerciseId));
    const daysHeld = lived.heldWeeks.size * 7;
    const end = plus(second, weeks * 7 - 1);
    lived.better(end);
    lived.days(plus(end, 1), plus(end, daysHeld));
  }
  isOwn(`${weeks} weeks of progression`);
  expect(legsOf(lived.state()).length).toBeGreaterThan(2);
  return { light, heavyBeforeTheRunWasSaved };
}

const plain = {
  change: "nothing",
  changedOn: 0,
  run: "the race",
  skips: false,
} as const;

describe("the lifts around a race", () => {
  describe.each(DISTANCES)("a %s", (distance) => {
    it.each(RACE_DAYS)(
      "on a %s, whatever is said and saved",
      (raceDay) => {
        let light = 0;
        let late = 0;
        for (const said of SAID)
          for (const ran of RAN) {
            const seen = check({ distance, raceDay, said, ran, ...plain });
            light += seen.light;
            late += seen.heavyBeforeTheRunWasSaved ? 1 : 0;
          }
        // Not vacuous.
        expect(light).toBeGreaterThan(20);
        expect(late).toBeGreaterThan(3);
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
          run: fc.constantFrom(...RUNS),
          skips: fc.boolean(),
        }),
        (life: Life) => {
          check(life);
          seen.add(life.change).add(life.said).add(life.run);
        }
      )
    );
    expect(seen.size).toBeGreaterThan(CHANGES.length + SAID.length - 2);
  }, 60_000);
});
