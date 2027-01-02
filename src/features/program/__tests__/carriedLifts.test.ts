/**
 * Sunday's long run done on the Monday, and the lift that is on it (D4 with
 * the default week, whose long run is on Sunday and whose first lift is on
 * Monday). On plans as setup makes them.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  weekPosition,
} from "@/lib/dateHelpers";
import { layOutWeek, liftsOpeningNextWeek } from "@/lib/layOutWeek";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { liftWeekDayNames } from "@/lib/liftDayLabel";
import { isLongScheduledRun } from "@/lib/runSpacing";
import { todaySession } from "@/lib/todaySession";
import { buildTrainingPlanWorkspace } from "@/lib/trainingPlanWorkspace";
import {
  completionLandsOn,
  workoutCompletionDayIdentity,
} from "@/lib/workoutCompletion";
import { generateSchedule, type ScheduleDay } from "@/lib/scheduleUtils";
import {
  isLiftBesideCarried,
  liftAsDoneOn,
  liftBesideCarried,
  liftBesideCarriedLine,
  withLegsBesideCarried,
  withLiftsAroundCarried,
} from "../carriedLifts";
import { carriedToMonday, carryUndone } from "../carriedRun";
import {
  buildEasierSession,
  isLowerBodyDay,
  loadsTheLegs,
} from "../easierToday";
import { liftPlanInput, savedLiftPlan } from "../liftPlanInput";
import { backToBackPairs, sessionsBeforeLongRuns } from "../overlapModel";
import { buildPlan } from "../planBuilder";
import { generateProgram } from "../programEngine";
import type { ProgramState, WorkoutDay } from "../programTypes";
import { longRunDaysOf } from "../runPlacement";
import { rollRunWeeks } from "../weekRollover";

/** A Monday. */
const START = "2026-03-09";
const plus = (day: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(day), days));
const SUNDAY = plus(START, 6);
const MONDAY = plus(START, 7);

/** A runner's plan to a half 14 weeks on, in the week setup made it. */
function setUp(lifts: number, runs: number) {
  const draft = {
    step: 7,
    primaryGoal: "general",
    daysPerWeek: lifts,
    equipment: "full_gym",
    runFrequency: "regularly",
    runMode: "race_prep",
    weeklyRunDays: runs,
    raceDistance: "half",
    raceTargetDate: plus(START, 14 * 7 - 1),
    injuries: ["none"],
    gender: "male",
    heightCm: 178,
    weightKg: 80,
    heightUnit: "cm",
    weightUnit: "kg",
    trainingWhy: "",
    experience: "intermediate",
  } as unknown as OnboardingDraft;
  const plan = buildOnboardingPlan(draft, "recomp", START);
  const profile = {
    ...plan.profileUpdates,
    experience: "intermediate",
    weightKg: 80,
  } as unknown as UserProfile;
  return { profile, state: plan.programState };
}
type Home = ReturnType<typeof setUp>;

/** The same four lifts and two runs on the days setup gave them until 25
 *  December 2026, which the plans made before then keep: Monday, Thursday,
 *  Friday and Saturday, opening on legs. Made since, it opens on an upper
 *  session (`withLiftsSpaced`). */
function setUpBeforeSpacing(): Home {
  const { profile, state } = setUp(4, 2);
  const [first, ...rest] = state.workouts;
  const type = { 2: "rest", 6: "lift" } as Record<number, "rest" | "lift">;
  return {
    profile: {
      ...profile,
      weekSchedule: profile.weekSchedule!.map((d) =>
        type[d.day] ? { ...d, type: type[d.day] } : d
      ),
    },
    state: { ...state, workouts: [...rest, first] },
  };
}

const names = (state: ProgramState) => state.workouts.map((d) => d.dayName);
const plain = (state: ProgramState) =>
  state.workouts.map(({ placeBeforeRace: _place, ...day }) => day);
const done = (state: ProgramState, count = state.workouts.length) => ({
  ...state,
  workouts: state.workouts.map((day, i) =>
    i < count ? { ...day, completed: true } : day
  ),
});
const roll = ({ profile }: Home, state: ProgramState, day: string) =>
  rollRunWeeks(state, profile, day, "none", []).state;
const longOn = (state: ProgramState, day: string) => {
  const run = state.runDays!.find(
    (rd) => rd.date === day && isLongScheduledRun(rd)
  );
  expect(run, `a long run on ${day}`).toBeDefined();
  return run!.id!;
};
/** The Sunday's long run put on tomorrow. */
const carriedOn = (home: Home, state: ProgramState, sunday: string) =>
  carriedToMonday(
    state,
    longOn(state, sunday),
    sunday,
    home.profile.weekSchedule!
  )!;
const said = (home: Home, state: ProgramState, today: string) =>
  liftBesideCarriedLine(
    liftBesideCarried(state, today, home.profile.weekSchedule)
  );

describe("upper and lower days, four lifts, the long run on Sunday", () => {
  const home = setUpBeforeSpacing();
  const opensOnLegs = done(home.state);
  const opening = (state: ProgramState) => state.workouts.map(isLowerBodyDay);
  const own = roll(home, opensOnLegs, MONDAY);
  const schedule = home.profile.weekSchedule!;

  it("would open the week on legs", () => {
    expect(schedule.find((d) => d.day === 1)?.type).toBe("lift");
    expect(opening(own)[0]).toBe(true);
    expect(opening(own)).toContain(false);
  });

  it("opens on an upper session when the long run is put on tomorrow", () => {
    const line = said(home, opensOnLegs, SUNDAY);
    expect(line).toMatch(
      /^Monday’s lift becomes Upper [AB], and Lower [AB] moves later in the week\.$/
    );
    const waiting = carriedOn(home, opensOnLegs, SUNDAY);
    expect(said(home, waiting, SUNDAY)).toBe(line);
    const monday = roll(home, waiting, MONDAY);
    expect(
      monday.runDays!.find((run) => run.date === MONDAY)?.carried
    ).toBeDefined();
    expect(opening(monday)[0]).toBe(false);
    // The lifts themselves are the plan's, each once.
    const byName = (state: ProgramState) =>
      plain(state).sort((a, b) => a.dayName.localeCompare(b.dayName));
    expect(byName(monday)).toEqual(byName(own));
    // The session the notice named is the one there.
    const letter = /becomes (Upper [AB])/.exec(line!)![1];
    expect(liftWeekDayNames(names(monday))[0]).toBe(letter);
  });

  it("says on Sunday what Monday opens with", () => {
    const { profile } = home;
    const tomorrow = (programState: ProgramState) =>
      liftsOpeningNextWeek(
        layOutWeek({
          weekKey: START,
          today: SUNDAY,
          profile,
          programState,
          workouts: [],
          runs: [],
          claimMap: new Map(),
        }),
        profile,
        programState
      )[0].lift.workout?.dayName;
    const waiting = carriedOn(home, opensOnLegs, SUNDAY);
    expect(tomorrow(opensOnLegs)).toBe(names(own)[0]);
    expect(tomorrow(waiting)).toBe(names(roll(home, waiting, MONDAY))[0]);
  });

  it("does the same taken on the Monday, and Undo puts it back", () => {
    const run = longOn(opensOnLegs, SUNDAY);
    expect(said(home, own, MONDAY)).toBe(said(home, opensOnLegs, SUNDAY));
    const taken = carriedToMonday(own, run, MONDAY, schedule, [], true)!;
    expect(opening(taken)[0]).toBe(false);
    const back = carryUndone(taken, run, MONDAY, schedule, true)!;
    expect(back.workouts).toEqual(own.workouts);
  });

  it("moves no lift under one open on the phone, there or back", () => {
    const run = longOn(opensOnLegs, SUNDAY);
    const taken = carriedToMonday(own, run, MONDAY, schedule, [], true)!;
    const startedAs = {
      weekNumber: taken.weekNumber,
      dayIndex: 0,
      dayIdentity: workoutCompletionDayIdentity(taken.workouts[0])!,
      liftWeekKey: taken.liftWeekKey,
    };
    const lands = (state: ProgramState) =>
      completionLandsOn(state, startedAs, "w1");
    expect(lands(taken)).toBe(true);
    const back = carryUndone(taken, run, MONDAY, schedule)!;
    expect(back.runDays!.some((rd) => rd.carried)).toBe(false);
    expect(back.workouts).toEqual(taken.workouts);
    expect(lands(back)).toBe(true);
    // Moved, its finish would find another session in its place.
    expect(lands(carryUndone(taken, run, MONDAY, schedule, true)!)).toBe(false);
    // The next rollover gives the plan's order back all the same.
    const next = plus(MONDAY, 7);
    expect(names(roll(home, done(back), next))).toEqual(
      names(roll(home, done(own), next))
    );
    // And the offer says the lift stays, as it will.
    const offer = (underWay: boolean) =>
      liftBesideCarriedLine(liftBesideCarried(own, MONDAY, schedule, underWay));
    expect(offer(false)).toMatch(/^Monday’s lift becomes Upper/);
    expect(offer(true)).toMatch(/^Monday’s lift stays: Lower [AB]/);
  });

  it("gives the plan's order back at the next rollover", () => {
    const next = plus(MONDAY, 7);
    const monday = roll(home, carriedOn(home, opensOnLegs, SUNDAY), MONDAY);
    const rolled = roll(home, done(monday), next);
    expect(names(rolled)).toEqual(names(roll(home, done(own), next)));
    expect(rolled.workouts.some((d) => d.placeBeforeRace !== undefined)).toBe(
      false
    );
    // The session not reached still opens it (Lift4 (11)).
    expect(names(roll(home, done(monday, 1), next))[0]).toBe(names(monday)[1]);
  });

  it("never moves one done, skipped or chosen to be next", () => {
    const marked = (day: Partial<WorkoutDay>, at: number): ProgramState => ({
      ...own,
      workouts: own.workouts.map((d, i) => (i === at ? { ...d, ...day } : d)),
    });
    for (const state of [
      marked({ completed: true }, 0),
      marked({ completed: true }, 1),
      marked({ skipped: true }, 1),
      { ...own, nextWorkoutOverride: 0 },
    ])
      expect(withLiftsAroundCarried(state, MONDAY, schedule)).toBe(state);
    // Today's lift, already done, is not said to stay.
    expect(said(home, marked({ completed: true }, 0), MONDAY)).toBeNull();
    // One chosen stays, and is named.
    expect(said(home, { ...own, nextWorkoutOverride: 0 }, MONDAY)).toMatch(
      /^Monday’s lift stays: Lower [AB], with its leg lifts at about half weight\.$/
    );
  });

  it("stays as it was where the week is reached after its Monday", () => {
    const waiting = carriedOn(home, opensOnLegs, SUNDAY);
    expect(names(roll(home, waiting, plus(MONDAY, 2)))).toEqual(names(own));
  });

  it("says nothing where Monday's lift has none for the legs", () => {
    // The leg session done, and the upper one after it next.
    const one = done(home.state, 1);
    expect(isLowerBodyDay(home.state.workouts[1])).toBe(false);
    expect(said(home, one, SUNDAY)).toBeNull();
    const monday = roll(home, carriedOn(home, one, SUNDAY), MONDAY);
    expect(names(monday)).toEqual(names(roll(home, one, MONDAY)));
  });

  it("moves and says nothing in a plan made now, which opens on an upper day", () => {
    const now = setUp(4, 2);
    const week = done(now.state);
    expect(isLowerBodyDay(now.state.workouts[0])).toBe(false);
    expect(said(now, week, SUNDAY)).toBeNull();
    expect(names(roll(now, carriedOn(now, week, SUNDAY), MONDAY))).toEqual(
      names(roll(now, week, MONDAY))
    );
  });

  it("says nothing where Monday has no lift", () => {
    const rested = schedule.map((d) =>
      d.day === 1 ? { ...d, type: "rest" as const } : d
    );
    expect(liftBesideCarried(opensOnLegs, SUNDAY, rested)).toBeNull();
    expect(liftBesideCarried(opensOnLegs, SUNDAY, undefined)).toBeNull();
  });
});

describe.each([
  [3, 3],
  [2, 4],
])("%i full-body lifts and %i runs", (lifts, runs) => {
  const home = setUp(lifts, runs);

  it("keeps the order, and names the lift that stays before the person agrees", () => {
    expect(home.state.workouts.every(isLowerBodyDay)).toBe(true);
    const all = done(home.state);
    const line = said(home, all, SUNDAY);
    expect(line).toMatch(
      /^Monday’s lift stays: Full Body [ABC], with its leg lifts at about half weight\.$/
    );
    const monday = roll(home, carriedOn(home, all, SUNDAY), MONDAY);
    expect(monday.workouts).toEqual(roll(home, all, MONDAY).workouts);
    // The one named on Sunday is the one that is there on Monday.
    expect(said(home, roll(home, all, MONDAY), MONDAY)).toBe(line);
  });

  it("names the session still to do on Monday in a week started early", () => {
    const early = { ...home.state, liftWeekKey: MONDAY };
    const saturday = done(early, 1);
    const [, second] = liftWeekDayNames(names(early));
    expect(said(home, saturday, SUNDAY)).toBe(
      `Monday’s lift stays: ${second}, which works your legs.`
    );
    const monday = roll(home, carriedOn(home, saturday, SUNDAY), MONDAY);
    expect(monday.workouts).toEqual(saturday.workouts);
    // On the Monday, one done is that day's.
    expect(said(home, saturday, MONDAY)).toBeNull();
  });
});

describe("the full-body session beside the long run", () => {
  const home = setUp(3, 3);
  const schedule = home.profile.weekSchedule!;
  const weighted = (state: ProgramState): ProgramState => ({
    ...state,
    workouts: state.workouts.map((day) => ({
      ...day,
      exercises: day.exercises.map((ex) =>
        ex.movementCategory === "core" ? ex : { ...ex, weight: 60 }
      ),
    })),
  });
  const all = done(weighted(home.state));
  const monday = roll(home, carriedOn(home, all, SUNDAY), MONDAY);
  const [stored] = monday.workouts;
  const asDone = liftAsDoneOn(stored, monday, MONDAY, schedule);
  const longRun = monday.runDays!.find((rd) => rd.carried)!;
  const withRun = (change: Partial<typeof longRun>): ProgramState => ({
    ...monday,
    runDays: monday.runDays!.map((rd) =>
      rd === longRun ? { ...rd, ...change } : rd
    ),
  });

  it("has its leg lifts at half weight that day, and the rest as planned", () => {
    expect(stored.exercises.some(loadsTheLegs)).toBe(true);
    asDone.exercises.forEach((ex, i) => {
      const planned = stored.exercises[i];
      if (!loadsTheLegs(planned)) return expect(ex).toBe(planned);
      expect(ex.weight, ex.name).toBeGreaterThan(0);
      expect(ex.weight, ex.name).toBeLessThanOrEqual(planned.weight * 0.6);
      // The plan's weight goes with it, for what the day is read against.
      expect(ex.preDeloadWeight).toBe(planned.weight);
      // The work is the plan's: only the weight is lighter.
      expect([ex.sets, ex.reps]).toEqual([planned.sets, planned.reps]);
    });
  });

  it("leaves the plan as it was, and every other day at its own weights", () => {
    const own = structuredClone(monday);
    liftAsDoneOn(stored, monday, MONDAY, schedule);
    expect(monday).toEqual(own);
    expect(liftAsDoneOn(stored, monday, plus(MONDAY, 2), schedule)).toBe(
      stored
    );
    expect(liftAsDoneOn(stored, monday, plus(MONDAY, 7), schedule)).toBe(
      stored
    );
  });

  it("is light with the run still to do or done, and not once it is skipped or back on Sunday", () => {
    const beside = (state: ProgramState | null) =>
      isLiftBesideCarried(state, MONDAY, schedule);
    expect(beside(monday)).toBe(true);
    expect(beside(withRun({ status: "completed_exact" }))).toBe(true);
    expect(beside(withRun({ status: "skipped" }))).toBe(false);
    const back = carryUndone(monday, longRun.id!, MONDAY, schedule)!;
    expect(beside(back)).toBe(false);
    expect(beside(null)).toBe(false);
  });

  it("is not light once a session is done or skipped, which makes the next one another day's", () => {
    expect(isLiftBesideCarried(done(monday, 1), MONDAY, schedule)).toBe(false);
    const skipped = {
      ...monday,
      workouts: monday.workouts.map((day, i) =>
        i === 0 ? { ...day, skipped: true } : day
      ),
    };
    expect(isLiftBesideCarried(skipped, MONDAY, schedule)).toBe(false);
  });

  it("is not light on a Monday the week has no lift on", () => {
    const rested = schedule.map((d) =>
      d.day === 1 ? { ...d, type: "rest" as const } : d
    );
    expect(isLiftBesideCarried(monday, MONDAY, rested)).toBe(false);
    expect(isLiftBesideCarried(monday, MONDAY, undefined)).toBe(false);
  });

  it("waits for the Monday: nothing is light on the Sunday the run is moved", () => {
    const moved = carriedOn(home, all, SUNDAY);
    for (const day of [SUNDAY, MONDAY])
      expect(isLiftBesideCarried(moved, day, schedule), day).toBe(false);
  });

  it("promises no lighter leg lifts where none can be", () => {
    const line = (state: ProgramState) => said(home, done(state), SUNDAY);
    const at = (weight: number) =>
      weighted(home.state).workouts.map((day) => ({
        ...day,
        exercises: day.exercises.map((ex) =>
          loadsTheLegs(ex) ? { ...ex, weight } : ex
        ),
      }));
    expect(line({ ...home.state, workouts: at(0) })).toMatch(
      /, which works your legs\.$/
    );
    expect(line({ ...home.state, workouts: at(60) })).toMatch(
      /, with its leg lifts at about half weight\.$/
    );
  });

  it("says a lift already open keeps its weights", () => {
    const kept = roll(home, all, MONDAY);
    const line = (underWay: boolean) =>
      liftBesideCarriedLine(
        liftBesideCarried(kept, MONDAY, schedule, underWay)
      );
    expect(line(false)).toMatch(/at about half weight\.$/);
    expect(line(true)).toMatch(/, which works your legs\.$/);
  });

  it("is not warned of as heavy legs beside a hard run, and Home knows why it is light", () => {
    const shown = (programState: ProgramState) => {
      const input = {
        today: MONDAY,
        profile: home.profile,
        programState,
        workouts: [],
        runs: [],
        claimMap: new Map(),
      };
      const week = layOutWeek({ weekKey: MONDAY, ...input });
      const [first] = buildTrainingPlanWorkspace({
        ...input,
        todayKey: MONDAY,
      }).days;
      return {
        clash: week.days[0].clash,
        loadsLegs: first.activities.some((a) => a.loadsLegs),
        isLightForLongRun: todaySession({
          ...input,
          week,
          createdAtMs: 0,
          nowMs: parseLocalDate(MONDAY).getTime(),
          lifetimeRuns: 3,
          lifetimeMeals: 3,
        }).lift!.isLightForLongRun,
      };
    };
    expect(shown(monday)).toEqual({
      clash: false,
      loadsLegs: false,
      isLightForLongRun: true,
    });
    // A long run planned on the Monday leaves the lift as it is, and is.
    expect(shown(withRun({ carried: undefined }))).toEqual({
      clash: true,
      loadsLegs: true,
      isLightForLongRun: undefined,
    });
  });

  it("doesn't take half of an easier session's weight", () => {
    const easier = buildEasierSession(stored);
    const light = withLegsBesideCarried(
      { ...stored, exercises: easier.exercises },
      monday.settings,
      stored
    );
    light.exercises.forEach((ex, i) => {
      if (loadsTheLegs(ex))
        expect(ex.weight, ex.name).toBe(asDone.exercises[i].weight);
      expect(ex.sets).toBe(easier.exercises[i].sets);
    });
  });

  it("doesn't blame a lift's last drop for the day's weight", () => {
    const at = stored.exercises.findIndex(loadsTheLegs);
    const lowered = {
      exerciseId: stored.exercises[at].exerciseId,
      from: 70,
      unit: "kg" as const,
      target: 5,
    };
    const day = {
      ...stored,
      exercises: stored.exercises.map((ex, i) =>
        i === at ? { ...ex, lowered } : ex
      ),
    };
    expect(
      withLegsBesideCarried(day, monday.settings).exercises[at].lowered
    ).toEqual({ ...lowered, shown: true });
  });
});

describe("lifts built again on the Monday the long run is on", () => {
  it.each([
    { lifts: 4, runs: 2, to: 4 },
    { lifts: 6, runs: 3, to: 6 },
    { lifts: 5, runs: 3, to: 6 },
  ])(
    "$lifts lifts and $runs runs, now $to: no leg session goes back beside it",
    ({ lifts, runs, to }) => {
      // Four and two open on legs only as they were made before.
      const home = lifts === 4 ? setUpBeforeSpacing() : setUp(lifts, runs);
      const { profile } = home;
      const all = done(home.state);
      const plan = roll(home, all, MONDAY);
      const long = longOn(all, SUNDAY);
      const carried = carriedToMonday(
        plan,
        long,
        MONDAY,
        profile.weekSchedule!
      )!;
      const saved = savedLiftPlan(profile);
      const save = (state: ProgramState, today = MONDAY) =>
        buildPlan({
          ...liftPlanInput({
            profile,
            programState: state,
            saved,
            draft: { ...saved, liftDays: to, sessionMinutes: 45 },
            recentLayoff: "none",
            recentRuns: [],
            rebuildLiftDays: true,
          }),
          currentDate: today,
        });
      const opensOnLegs = (state: ProgramState) =>
        isLowerBodyDay(state.workouts[0]);
      const rebuilt = save(carried);
      const monday = rebuilt.weekSchedule.find((d) => d.day === 1)!.type;
      expect(monday === "lift" || monday === "both").toBe(true);
      expect(
        rebuilt.programState.runDays!.some(
          (run) => run.carried && run.date === MONDAY
        )
      ).toBe(true);
      expect(opensOnLegs(rebuilt.programState)).toBe(false);
      // Done already, or on a later day, the Monday has gone by, and the
      // plan opens as it is built, on legs.
      const ran = {
        ...carried,
        manualCompletions: { [long]: { completedAt: 1 } },
      } as unknown as ProgramState;
      expect(opensOnLegs(save(ran).programState)).toBe(true);
      expect(opensOnLegs(save(carried, plus(MONDAY, 1)).programState)).toBe(
        true
      );
    }
  );

  it("leaves the days alone when a save keeps them", () => {
    const home = setUp(4, 2);
    const plan = roll(home, done(home.state), MONDAY);
    // Put there with a lift open, so its week never moved.
    const under = carriedToMonday(
      roll(home, done(home.state), MONDAY),
      longOn(done(home.state), SUNDAY),
      MONDAY,
      home.profile.weekSchedule!
    )!;
    expect(names(under)).toEqual(names(plan));
    const saved = savedLiftPlan(home.profile);
    const kept = buildPlan({
      ...liftPlanInput({
        profile: home.profile,
        programState: under,
        saved,
        draft: saved,
        recentLayoff: "none",
        recentRuns: [],
      }),
      currentDate: MONDAY,
    }).programState;
    expect(names(kept)).toEqual(names(plan));
  });
});

describe("what Sunday says of Monday's lift, whatever the week left undone", () => {
  it.each([
    // The weeks setup makes with a long run on Sunday and a lift on Monday.
    [4, 2],
    [5, 3],
    [6, 2],
    [6, 3],
  ])("%i lifts and %i runs: the session Monday opens with", (lifts, runs) => {
    const home = setUp(lifts, runs);
    const { profile } = home;
    const tomorrow = (programState: ProgramState, sunday: string) =>
      liftsOpeningNextWeek(
        layOutWeek({
          weekKey: localWeekKey(parseLocalDate(sunday)),
          today: sunday,
          profile,
          programState,
          workouts: [],
          runs: [],
          claimMap: new Map(),
        }),
        profile,
        programState
      )[0];
    let sundaysNamed = 0;
    // Over two Sundays running, so the second is read off a week whose order
    // the first has already moved.
    let start = home.state;
    let sunday = SUNDAY;
    for (let week = 0; week < 2; week++) {
      let carriedWeek: ProgramState | null = null;
      for (let mask = 0; mask < 1 << lifts; mask++) {
        const left: ProgramState = {
          ...start,
          workouts: start.workouts.map((day, i) => ({
            ...day,
            completed: (mask & (1 << i)) !== 0,
          })),
        };
        const long = left.runDays!.find(
          (rd) => rd.date === sunday && isLongScheduledRun(rd)
        );
        if (!long) continue;
        const waiting = carriedToMonday(
          left,
          long.id!,
          sunday,
          profile.weekSchedule!
        );
        if (!waiting) continue;
        const monday = roll(home, waiting, plus(sunday, 1));
        carriedWeek = monday;
        const label = `week ${week}, done ${mask.toString(2)}`;
        const named = liftWeekDayNames(names(monday))[0];
        const beside = liftBesideCarried(left, sunday, profile.weekSchedule);
        if (beside) {
          sundaysNamed += 1;
          expect(beside.instead ?? beside.lift, label).toBe(named);
        }
        // And Home's "tomorrow", where Monday has a lift.
        const next = tomorrow(waiting, sunday);
        if (next?.date === plus(sunday, 1))
          expect(
            liftWeekDayNames(names(left))[next.lift.index!],
            `${label}, Home`
          ).toBe(named);
      }
      if (!carriedWeek) break;
      start = carriedWeek;
      sunday = plus(sunday, 7);
    }
    expect(sundaysNamed).toBeGreaterThan(0);
  });
});

describe("every split setup makes", () => {
  it.each([2, 3, 4, 5, 6])(
    "%i lifts: no leg session on Monday where another could go there, and the rest as well placed as they can be",
    (lifts) => {
      for (let runs = 1; runs + lifts <= 7; runs++) {
        const schedule: ScheduleDay[] = generateSchedule(lifts, runs);
        const { workouts } = generateProgram(
          lifts,
          undefined,
          "general",
          undefined,
          schedule
        );
        const pairs = backToBackPairs(schedule, lifts);
        const eves = sessionsBeforeLongRuns(schedule, lifts);
        const runDays = longRunDaysOf(schedule, false).map((day) => ({
          type: "long",
          date: plus(MONDAY, weekPosition(day)),
        })) as ProgramState["runDays"];
        /** Leg sessions on a long run's eve, or on two days running. */
        const badlyPlaced = (legs: boolean[]) =>
          pairs.filter((next, i) => next && legs[i] && legs[i + 1]).length +
          eves.filter((at) => legs[at]).length;
        /** The best any order with no leg session first can do. */
        const least = (count: number) =>
          Math.min(
            ...Array.from({ length: 1 << lifts }, (_, mask) =>
              Array.from({ length: lifts }, (_, k) => (mask & (1 << k)) !== 0)
            )
              .filter(
                (legs) => !legs[0] && legs.filter(Boolean).length === count
              )
              .map(badlyPlaced)
          );
        for (let opens = 0; opens < lifts; opens++) {
          const week = workouts.map((_, k) => workouts[(k + opens) % lifts]);
          const moved = withLiftsAroundCarried(
            { workouts: week, runDays },
            MONDAY,
            schedule
          ).workouts!;
          const label = `${lifts} + ${runs}, opening on ${week[0].dayName}`;
          expect([...moved].map((d) => d.dayName).sort(), label).toEqual(
            week.map((d) => d.dayName).sort()
          );
          const liftsOnMonday = schedule.some(
            (d) => d.day === 1 && (d.type === "lift" || d.type === "both")
          );
          if (!liftsOnMonday) continue;
          const legs = moved.map(isLowerBodyDay);
          if (legs.every(Boolean)) continue;
          expect(legs[0], label).toBe(false);
          if (moved === week) continue;
          expect(badlyPlaced(legs), label).toBe(
            least(legs.filter(Boolean).length)
          );
        }
      }
    }
  );
});
