/**
 * The days after a race with nothing heavy for the legs (`afterRace.ts`).
 * The week after opened on the session next in the plan's order: in 34 of 44
 * setups with a Sunday race, a squat or a deadlift at full weight the day
 * after it, a marathon included (hybrid sweep, 23 December 2026).
 */
import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { isLowerBodyDay, loadsTheLegs } from "../easierToday";
import {
  afterRaceOrder,
  layAfterRace,
  legFreeDays,
  legFreeLine,
  legFreeWindow,
  liftDatesOf,
} from "../afterRace";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { advanceWeek } from "../programEngine";
import type { ProgramState, RunPlan } from "../programTypes";

/** A Sunday, and the Monday after it. */
const RACE = "2027-04-18";
const AFTER = "2027-04-19";
const plus = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));

const recovering = (distance: string, targetDate = RACE): RunPlan => ({
  mode: "race_prep",
  raceGoal: { distance, targetDate },
  phase: "recovery",
});

function plan(over: Partial<PlanBuilderInput>) {
  return buildPlan({
    primaryGoal: "general",
    experience: "intermediate",
    nutritionPhase: "recomp",
    bodyweightKg: 74,
    liftDays: 4,
    equipment: "full_gym",
    sessionMinutes: 60,
    runMode: "race_prep",
    weeklyRunDays: 3,
    raceGoal: { distance: "half", targetDate: RACE },
    injuries: [],
    currentDate: "2027-01-04",
    preserveHistory: false,
    ...over,
  } as PlanBuilderInput);
}

/** The week after a race, as the rollover makes it from race week. */
function weekAfter(
  built: ReturnType<typeof plan>,
  distance: string,
  { targetDate = RACE, leading = 0 } = {}
): ProgramState {
  const { workouts } = built.programState;
  // Race week opened on the plan's `leading` session; the rest were rested.
  const order = [...workouts.slice(leading), ...workouts.slice(0, leading)];
  return advanceWeek(
    {
      ...built.programState,
      raceWeek: "race",
      currentPhase: "deload",
      liftWeekKey: "2027-04-12",
      runPlan: recovering(distance, targetDate),
      workouts: order.map((day, i) => ({
        ...day,
        completed: i === 0,
        skipped: i > 0,
      })),
    },
    "intermediate",
    AFTER,
    null,
    { weekSchedule: built.weekSchedule }
  );
}

const names = (state: Pick<ProgramState, "workouts">) =>
  state.workouts.map((day) => day.dayName);

describe("legFreeDays", () => {
  it("is two after a half, five after a marathon or longer, none after a 5K or 10K", () => {
    expect(
      ["5k", "10k", "half", "marathon", "50k", "50mi", "100k"].map(legFreeDays)
    ).toEqual([0, 0, 2, 5, 5, 5, 5]);
    expect(legFreeDays(undefined)).toBe(0);
  });

  it("counts from the race, not from the week", () => {
    expect(legFreeWindow(recovering("half", "2027-04-17"))).toEqual({
      distance: "half",
      from: "2027-04-18",
      to: "2027-04-19",
    });
    expect(legFreeWindow(recovering("10k"))).toBeNull();
    // A goal chosen during the recovery carries the race it waits on.
    expect(
      legFreeWindow({
        mode: "rolling",
        recoveryRace: { distance: "marathon", targetDate: RACE },
      })?.to
    ).toBe("2027-04-23");
  });

  it("says the days in words", () => {
    expect(legFreeLine(recovering("marathon"))).toBe(
      "Nothing heavy for your legs in the five days after a marathon."
    );
    expect(legFreeLine(recovering("5k"))).toBeNull();
  });
});

describe("the week after a race", () => {
  const setups = (
    [
      ["general", "intermediate", [2, 3, 4, 5, 6]],
      ["running", "intermediate", [2, 3, 4]],
      ["general", "beginner", [2, 3, 4]],
    ] as const
  ).flatMap(([primaryGoal, experience, lifts]) =>
    lifts.flatMap((liftDays) =>
      [2, 3, 4, 5].map((weeklyRunDays) => ({
        primaryGoal,
        experience,
        liftDays,
        weeklyRunDays,
      }))
    )
  );

  it.each(["half", "marathon"])(
    "has no heavy leg lift in the days after a %s, in 44 setups, and keeps its sessions",
    (distance) => {
      expect(setups).toHaveLength(44);
      const heavy: string[] = [];
      const days = legFreeDays(distance);
      for (const setup of setups) {
        const built = plan(setup);
        for (let leading = 0; leading < setup.liftDays; leading++) {
          const state = weekAfter(built, distance, { leading });
          expect(state.workouts).toHaveLength(setup.liftDays);
          expect(state.workouts.every((d) => !d.skipped)).toBe(true);
          const dates = liftDatesOf(AFTER, built.weekSchedule);
          state.workouts.forEach((day, i) => {
            if (dates[i] > plus(RACE, days)) return;
            for (const ex of day.exercises.filter(loadsTheLegs)) {
              const own = built.programState.workouts
                .flatMap((d) => d.exercises)
                .find((e) => e.instanceId === ex.instanceId)!;
              // Half on the kit's own steps: an empty bar is the least a
              // barbell goes to.
              if (own.weight > 40 && ex.weight > own.weight * 0.6)
                heavy.push(
                  `${JSON.stringify(setup)} ${dates[i]} ${ex.exerciseId} ${ex.weight} of ${own.weight}`
                );
            }
          });
        }
      }
      expect(heavy).toEqual([]);
    }
  );

  it("opens on the upper-body days, then the legs, and has the plan's order back the week after", () => {
    const built = plan({ liftDays: 4 });
    const legs = built.programState.workouts.findIndex(isLowerBodyDay);
    const after = weekAfter(built, "marathon", { leading: legs });
    expect(after.workouts.map(isLowerBodyDay)).toEqual([
      false,
      false,
      true,
      true,
    ]);
    const all = names(built.programState);
    const order = [...all.slice(legs), ...all.slice(0, legs)];
    const done = (n: number) => ({
      ...after,
      workouts: after.workouts.map((d, i) => ({ ...d, completed: i < n })),
    });
    const next = (state: ProgramState) =>
      advanceWeek(state, "intermediate", "2027-04-26");
    // Nothing owed, or nothing done: the plan's own order.
    expect(names(next(done(4)))).toEqual(order);
    expect(names(next(done(0)))).toEqual(order);
    // The session not reached opens the week, the plan's order after it.
    const waiting = names(after)[3];
    const at = order.indexOf(waiting);
    expect(names(next(done(3)))).toEqual([
      ...order.slice(at),
      ...order.slice(0, at),
    ]);
    for (const day of next(done(4)).workouts)
      expect(day).not.toHaveProperty("placeBeforeRace");
  });

  it("gives the legs their weight back", () => {
    const built = plan({ liftDays: 2, weeklyRunDays: 4 });
    const own = new Map(
      built.programState.workouts.flatMap((d) =>
        d.exercises.map((ex) => [ex.instanceId, ex.weight])
      )
    );
    const after = weekAfter(built, "marathon");
    const next = advanceWeek(
      {
        ...after,
        workouts: after.workouts.map((d) => ({ ...d, completed: true })),
      },
      "intermediate",
      "2027-04-26"
    );
    for (const ex of next.workouts.flatMap((d) => d.exercises))
      expect(ex.weight, ex.exerciseId).toBe(own.get(ex.instanceId));
  });

  it("changes nothing after a 10K, or once the days have passed", () => {
    const built = plan({});
    const plain = names(weekAfter(built, "10k"));
    expect(plain).toEqual(names(built.programState));
    // A half on the Friday: its two days are over by Monday.
    const friday = weekAfter(built, "half", { targetDate: "2027-04-16" });
    expect(names(friday)).toEqual(plain);
    expect(
      friday.workouts
        .flatMap((d) => d.exercises)
        .some((ex) => ex.preDeloadWeight !== undefined)
    ).toBe(false);
  });

  it("stays light on a rebuild inside it", () => {
    const built = plan({ liftDays: 2, weeklyRunDays: 4 });
    const after = weekAfter(built, "marathon");
    const rebuilt = plan({
      liftDays: 3,
      weeklyRunDays: 4,
      runMode: "freeform",
      raceGoal: undefined,
      currentDate: AFTER,
      existingState: after,
      preserveHistory: true,
    });
    expect(rebuilt.programState.raceWeek).toBe("after");
    const first =
      rebuilt.programState.workouts[0].exercises.filter(loadsTheLegs);
    expect(first.length).toBeGreaterThan(0);
    for (const ex of first)
      expect(ex.weight).toBeLessThan(ex.preDeloadWeight ?? 0);
  });
});

describe("afterRaceOrder", () => {
  const { workouts } = plan({ liftDays: 4 }).programState;
  const window = legFreeWindow(recovering("half"));

  it("keeps two leg sessions off two days running", () => {
    // Five lifts from Monday: upper on the half's two days, then the legs
    // a day apart, not Wednesday and Thursday.
    const five = plan({ liftDays: 5 }).programState.workouts;
    const dates = [19, 20, 21, 22, 23].map((d) => `2027-04-${d}`);
    const days = (distance: string) =>
      afterRaceOrder(
        five,
        dates,
        legFreeWindow(recovering(distance))
      ).order.map((i) => (isLowerBodyDay(five[i]) ? "legs" : "upper"));
    expect(days("half")).toEqual(["upper", "upper", "legs", "upper", "legs"]);
    // All five are a marathon's days: the legs are the latest that keeps
    // them apart, at half weight.
    expect(days("marathon")).toEqual([
      "upper",
      "upper",
      "legs",
      "upper",
      "legs",
    ]);
  });

  it("leaves days done where they are", () => {
    const week = workouts.map((d, i) => ({ ...d, completed: i === 0 }));
    const dates = ["2027-04-20", "2027-04-21", "2027-04-23"];
    const { order, inside } = afterRaceOrder(week, dates, window);
    expect(inside).toBe(1);
    expect(order).toHaveLength(3);
    expect(order).not.toContain(0);
    expect(isLowerBodyDay(week[order[0]])).toBe(false);
    const laid = layAfterRace(week, dates, window, false, "kg");
    expect(laid[0].dayName).toBe(week[0].dayName);
    expect(laid[0].completed).toBe(true);
  });
});
