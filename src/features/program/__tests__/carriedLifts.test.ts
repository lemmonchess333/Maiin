/**
 * Sunday's long run done on the Monday, and the lift that is on it (D4 with
 * the default week, whose long run is on Sunday and whose first lift is on
 * Monday). On plans as setup makes them.
 */
import { describe, expect, it } from "vitest";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
  weekPosition,
} from "@/lib/dateHelpers";
import { layOutWeek, liftsOpeningNextWeek } from "@/lib/layOutWeek";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { liftWeekDayNames } from "@/lib/liftDayLabel";
import { isLongScheduledRun } from "@/lib/runSpacing";
import { generateSchedule, type ScheduleDay } from "@/lib/scheduleUtils";
import {
  liftBesideCarried,
  liftBesideCarriedLine,
  withLiftsAroundCarried,
} from "../carriedLifts";
import { carriedToMonday, carryUndone } from "../carriedRun";
import { isLowerBodyDay } from "../easierToday";
import { backToBackPairs, sessionsBeforeLongRuns } from "../overlapModel";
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
  const home = setUp(4, 2);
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
    const back = carryUndone(taken, run, MONDAY, schedule)!;
    expect(back.workouts).toEqual(own.workouts);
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
      /^Monday’s lift stays: Lower [AB], which works your legs\.$/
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
      /^Monday’s lift stays: Full Body [ABC], which works your legs\.$/
    );
    const monday = roll(home, carriedOn(home, all, SUNDAY), MONDAY);
    expect(monday.workouts).toEqual(roll(home, all, MONDAY).workouts);
    // The one named on Sunday is the one that is there on Monday.
    expect(said(home, roll(home, all, MONDAY), MONDAY)).toBe(line);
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
