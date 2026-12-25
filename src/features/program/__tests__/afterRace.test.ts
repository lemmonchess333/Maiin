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
  legFreeSessionLine,
  legsAtHalf,
  liftDatesOf,
  raceHasLegsLighter,
  weekAfterNextLine,
  withLightLegs,
} from "../afterRace";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { advanceWeek, easeBackIn, legsBackIn } from "../programEngine";
import { legsBefore, liftSessionPurpose } from "@/lib/liftSessionPurpose";
import { MIN_RACE_RUN_DAYS } from "@/lib/raceGoalPlanner";
import type {
  ProgramState,
  RaceDistance,
  RunPlan,
  WorkoutDay,
} from "../programTypes";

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
const past = (distance: string, targetDate = RACE) => ({
  runPlan: recovering(distance, targetDate),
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
    expect(legFreeWindow(past("half", "2027-04-17"))).toEqual({
      distance: "half",
      from: "2027-04-18",
      to: "2027-04-19",
    });
    expect(legFreeWindow(past("10k"))).toBeNull();
    // A goal chosen during the recovery carries the race it waits on.
    expect(
      legFreeWindow({
        runPlan: {
          mode: "rolling",
          recoveryRace: { distance: "marathon", targetDate: RACE },
        },
      })?.to
    ).toBe("2027-04-23");
    // The next race on the run plan doesn't hide the one just run.
    expect(
      legFreeWindow({
        raceRun: { distance: "marathon", targetDate: RACE },
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: "2027-08-01" },
        },
      })?.to
    ).toBe("2027-04-23");
  });

  it("says the days in words", () => {
    expect(legFreeLine(past("marathon"))).toBe(
      "Nothing heavy for your legs in the five days after a marathon."
    );
    expect(legFreeLine(past("5k"))).toBeNull();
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

  const finished = (state: ProgramState): ProgramState => ({
    ...state,
    workouts: state.workouts.map((d) => ({ ...d, completed: true })),
  });
  const slots = (state: Pick<ProgramState, "workouts">) =>
    new Map(
      state.workouts.flatMap((d) =>
        d.exercises.map((ex) => [ex.instanceId, ex])
      )
    );

  it("gives the legs their weight back after a half", () => {
    const built = plan({ liftDays: 2, weeklyRunDays: 4 });
    const own = slots(built.programState);
    const next = advanceWeek(
      finished(weekAfter(built, "half")),
      "intermediate",
      "2027-04-26"
    );
    expect(next.raceWeek).not.toBe("back");
    expect(next).not.toHaveProperty("raceRun");
    for (const [id, ex] of slots(next)) {
      expect(ex.weight, ex.exerciseId).toBe(own.get(id)?.weight);
      expect(ex.sets, ex.exerciseId).toBe(own.get(id)?.sets);
    }
  });

  it("starts the legs a step back in the second week after a marathon", () => {
    const built = plan({ liftDays: 2, weeklyRunDays: 4 });
    const own = slots(built.programState);
    const back = advanceWeek(
      finished(weekAfter(built, "marathon")),
      "intermediate",
      "2027-04-26"
    );
    expect(back.raceWeek).toBe("back");
    // Kept while the legs are a step back: the next race's taper can start
    // in this week.
    expect(back.raceRun?.targetDate).toBe(RACE);
    let legs = 0;
    for (const [id, ex] of slots(back)) {
      const was = own.get(id)!;
      if (loadsTheLegs(ex) && was.weight > 0) {
        legs++;
        expect(ex.weight, ex.exerciseId).toBeLessThan(was.weight);
        expect(ex.weight, ex.exerciseId).toBeGreaterThanOrEqual(
          was.weight * 0.8
        );
        expect(ex.sets, ex.exerciseId).toBe(was.sets - 1);
      } else {
        expect(ex.weight, ex.exerciseId).toBe(was.weight);
        expect(ex.sets, ex.exerciseId).toBe(was.sets);
      }
    }
    expect(legs).toBeGreaterThan(0);

    // A save that week keeps it, and once only.
    const saved = plan({
      liftDays: 2,
      weeklyRunDays: 4,
      runMode: "freeform",
      raceGoal: undefined,
      currentDate: "2027-04-27",
      existingState: back,
      preserveHistory: true,
    });
    expect(saved.programState.raceWeek).toBe("back");
    for (const [id, ex] of slots(saved.programState)) {
      expect(ex.weight, ex.exerciseId).toBe(slots(back).get(id)?.weight);
      expect(ex.sets, ex.exerciseId).toBe(slots(back).get(id)?.sets);
    }

    // The week after that has every set again.
    const third = advanceWeek(finished(back), "intermediate", "2027-05-03");
    expect(third.raceWeek).not.toBe("back");
    expect(third).not.toHaveProperty("raceRun");
    for (const [id, ex] of slots(third))
      expect(ex.sets, ex.exerciseId).toBe(own.get(id)?.sets);
  });

  it("starts the legs there on day 6 already, after a race on Saturday", () => {
    // Six lifts a week: the leg days are Friday and Saturday, day 6 and 7,
    // and they were the heaviest of the fortnight, at the plan's weight.
    const built = plan({ liftDays: 6, weeklyRunDays: 3 });
    const own = slots(built.programState);
    const saturday = { targetDate: "2027-04-17" };
    const after = weekAfter(built, "marathon", saturday);
    const legDays = after.workouts.filter(isLowerBodyDay);
    expect(after.workouts.slice(4).every(isLowerBodyDay)).toBe(true);
    const second = slots(
      advanceWeek(finished(after), "intermediate", "2027-04-26")
    );
    const lighter = legDays
      .flatMap((day) => day.exercises)
      .filter((ex) => loadsTheLegs(ex) && ex.weight > 0);
    expect(lighter.length).toBeGreaterThan(0);
    for (const ex of lighter) {
      const was = own.get(ex.instanceId)!;
      expect(ex.weight, ex.exerciseId).toBeLessThan(was.weight);
      expect(ex.weight, ex.exerciseId).toBe(second.get(ex.instanceId)?.weight);
      expect(ex.preDeloadWeight, ex.exerciseId).toBe(was.weight);
      // The lighter week's sets, and no more taken off.
      expect(ex.sets, ex.exerciseId).toBe(Math.ceil(was.sets / 2));
    }
    const says = (state: ProgramState, day: (typeof legDays)[number]) =>
      legFreeSessionLine(state, day, "2027-04-23");
    for (const day of legDays)
      expect(says(after, day)).toBe(
        "This session’s leg lifts are a little lighter than your plan’s while your legs recover."
      );
    // After a half the plan's own weights are back once its days are over.
    const half = weekAfter(built, "half", saturday);
    for (const day of half.workouts.filter(isLowerBodyDay)) {
      expect(says(half, day)).toBeNull();
      for (const ex of day.exercises)
        expect(ex.weight, ex.exerciseId).toBe(own.get(ex.instanceId)?.weight);
    }
  });

  it("starts the legs there on every day when the race was on a Monday", () => {
    // Its five days are over before the week begins.
    const built = plan({ liftDays: 4 });
    const own = slots(built.programState);
    const after = weekAfter(built, "marathon", { targetDate: "2027-04-12" });
    expect(names(after)).toEqual(names(built.programState));
    for (const [id, ex] of slots(after)) {
      const was = own.get(id)!.weight;
      if (loadsTheLegs(ex) && was > 0) {
        expect(ex.weight, ex.exerciseId).toBeLessThan(was);
        expect(ex.weight, ex.exerciseId).toBeGreaterThanOrEqual(was * 0.8);
      } else expect(ex.weight, ex.exerciseId).toBe(was);
    }
  });

  it("calls a wide step back a little lighter, not half", () => {
    // Dumbbells go 12.5, 10: a fifth off in one step, and half is 6.
    const goblet = (weight: number) => ({
      exercises: [
        {
          exerciseId: "goblet-squat",
          movementCategory: "knee_dominant",
          reps: 10,
          sets: 2,
          weight,
          preDeloadWeight: 12.5,
        } as never,
      ],
    });
    const says = (weight: number) =>
      legFreeSessionLine(past("marathon"), goblet(weight), "2027-04-24");
    expect(says(10)).toContain("a little lighter than your plan’s");
    expect(says(6)).toContain("about half weight");
  });

  it("takes the step off the weight a climbing lift was at, once", () => {
    const squat = {
      exerciseId: "squat",
      movementCategory: "knee_dominant",
      sets: 3,
      reps: 5,
      weight: 117.5,
      lowered: {
        exerciseId: "squat",
        from: 120,
        unit: "kg",
        target: 5,
        shown: true,
      },
    };
    const week = (over: object) =>
      legsBackIn(
        [{ exercises: [{ ...squat, ...over }] }] as never,
        false,
        "kg"
      )[0].exercises[0];
    const back = week({});
    expect(back).toMatchObject({
      weight: 105,
      sets: 2,
      lowered: { from: 120, rested: "race" },
    });
    // Two misses had it at 95 kg on its way back to 105: it came back from
    // a marathon at 95, no lighter than before the race.
    expect(
      week({ weight: 95, lowered: { ...squat.lowered, from: 105 } })
    ).toMatchObject({ weight: 85, sets: 2, lowered: { from: 105 } });
    // And a save in the same week changes nothing more.
    const again = legsBackIn([{ exercises: [back] }] as never, false, "kg")[0]
      .exercises[0];
    expect(again).toEqual(back);
  });

  it('takes the legs down once when "Ease back in" follows a race', () => {
    const built = plan({ liftDays: 2, weeklyRunDays: 4 });
    const own = slots(built.programState);
    // The week after was missed; its second week opens on the welcome back
    // sheet.
    const back = advanceWeek(
      weekAfter(built, "marathon"),
      "intermediate",
      "2027-04-26"
    );
    expect(back.raceWeek).toBe("back");
    expect(raceHasLegsLighter(back)).toBe(true);
    const tenth = slots(easeBackIn(back, 0.1));
    const fifth = slots(easeBackIn(back, 0.2));
    let legs = 0;
    for (const [id, ex] of slots(back)) {
      const was = own.get(id)!.weight;
      if (!(was > 0)) continue;
      if (loadsTheLegs(ex)) {
        legs++;
        expect(tenth.get(id)!.weight, ex.exerciseId).toBe(ex.weight);
        // Two weeks off or more asks for a fifth: off the old weight, not
        // off the tenth already gone.
        expect(fifth.get(id)!.weight, ex.exerciseId).toBeLessThan(ex.weight);
        if (was >= 40)
          expect(fifth.get(id)!.weight, ex.exerciseId).toBeGreaterThanOrEqual(
            was * 0.77
          );
        expect(fifth.get(id)!.lowered?.from, ex.exerciseId).toBe(was);
      } else expect(tenth.get(id)!.weight, ex.exerciseId).toBeLessThan(was);
    }
    expect(legs).toBeGreaterThan(0);
  });

  it("lets the lightest plate come off only in the days after a marathon", () => {
    // A squat holding the one lightest plate.
    const plate = [
      {
        exercises: [
          {
            exerciseId: "bodyweight-squat",
            movementCategory: "knee_dominant",
            sets: 3,
            reps: 8,
            weight: 2.5,
          },
        ],
      },
    ] as never as WorkoutDay[];
    const at = (toNone?: boolean) =>
      withLightLegs(plate[0], false, "kg", toNone).exercises[0].weight;
    expect(at()).toBe(2.5);
    expect(at(true)).toBe(0);
  });

  it("calls no session heavy where its leg lifts are at half weight", () => {
    const built = plan({ liftDays: 2, weeklyRunDays: 4 });
    const after = weekAfter(built, "marathon");
    // The next race booked on race day puts running back in the week.
    const runs = {
      ...after,
      runDays: [
        {
          id: "r",
          date: plus(AFTER, 1),
          type: "long",
          templateId: "long-run",
          status: "planned",
        },
      ],
    } as never as ProgramState;
    const day = after.workouts[0];
    expect(legsAtHalf(after, day)).toBe(true);
    const says = liftSessionPurpose(runs, day, AFTER);
    expect(says).toContain("about half weight");
    expect(says).not.toContain(legsBefore("long run"));
    // At the plan's weights the same session has the line.
    expect(
      liftSessionPurpose(
        { ...runs, raceWeek: undefined, currentPhase: "progression" },
        built.programState.workouts.find((d) =>
          d.exercises.some(loadsTheLegs)
        )!,
        AFTER
      )
    ).toContain(legsBefore("long run"));
  });

  it("keeps the legs light when the next race is saved on race day, or the Monday after", () => {
    const nextRace = {
      runMode: "race_prep" as const,
      raceGoal: { distance: "10k", targetDate: "2027-08-01" },
      preserveHistory: true,
    };
    for (const liftDays of [2, 3, 4, 5]) {
      const setup = { liftDays, weeklyRunDays: 3 };
      const built = plan({
        ...setup,
        raceGoal: { distance: "marathon", targetDate: RACE },
      });
      const full = slots(built.programState);
      const heavy = (state: ProgramState, from: string) => {
        const dates = liftDatesOf(AFTER, built.weekSchedule).filter(
          (d) => d >= from
        );
        return state.workouts
          .filter((d) => !d.completed && !d.skipped)
          .flatMap((day, i) =>
            dates[i] <= plus(RACE, 5)
              ? day.exercises
                  .filter(loadsTheLegs)
                  .filter((ex) => {
                    const own = full.get(ex.instanceId)?.weight ?? 0;
                    return own > 40 && ex.weight > own * 0.6;
                  })
                  .map((ex) => `${dates[i]} ${ex.exerciseId} ${ex.weight}`)
              : []
          );
      };
      const raceWeek: ProgramState = {
        ...built.programState,
        raceWeek: "race",
        currentPhase: "deload",
        liftWeekKey: "2027-04-12",
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "marathon", targetDate: RACE },
        },
        workouts: built.programState.workouts.map((d, i) => ({
          ...d,
          completed: i === 0,
          skipped: i > 0,
        })),
      };
      // Saved on the Sunday, after the race.
      const sunday = plan({
        ...setup,
        ...nextRace,
        currentDate: RACE,
        existingState: raceWeek,
      } as Partial<PlanBuilderInput>);
      const monday = advanceWeek(
        sunday.programState,
        "intermediate",
        AFTER,
        null,
        { weekSchedule: built.weekSchedule }
      );
      expect(monday.raceRun).toEqual({
        distance: "marathon",
        targetDate: RACE,
      });
      expect(heavy(monday, AFTER), `${liftDays} saved Sunday`).toEqual([]);

      // Saved on the Monday, and a settings save after it.
      const after = weekAfter(built, "marathon");
      const booked = plan({
        ...setup,
        ...nextRace,
        currentDate: AFTER,
        existingState: after,
      } as Partial<PlanBuilderInput>);
      expect(heavy(booked.programState, AFTER)).toEqual([]);
      const again = plan({
        ...setup,
        ...nextRace,
        sessionMinutes: 45,
        previousSessionMinutes: 60,
        currentDate: AFTER,
        existingState: booked.programState,
      } as Partial<PlanBuilderInput>);
      expect(again.programState.raceRun?.targetDate).toBe(RACE);
      expect(heavy(again.programState, AFTER)).toEqual([]);
    }
  });

  /* The next race inside its taper decided first: squats at full weight on
     the Monday after a marathon (25 December 2026). */
  describe("with the next race two to four weeks on, booked on race day", () => {
    const setup = { liftDays: 2, weeklyRunDays: 3 };
    const booked = (
      raced: RaceDistance,
      distance: RaceDistance,
      weeks: number
    ) => {
      const built = plan({
        ...setup,
        raceGoal: { distance: raced, targetDate: RACE },
      });
      const next = plus(RACE, weeks * 7);
      const save = (
        existingState: ProgramState,
        currentDate: string,
        over: Partial<PlanBuilderInput> = {}
      ) =>
        plan({
          ...setup,
          runMode: "race_prep",
          raceGoal: { distance, targetDate: next },
          currentDate,
          existingState,
          preserveHistory: true,
          ...over,
        }).programState;
      const race = save(
        {
          ...built.programState,
          raceWeek: "race",
          currentPhase: "deload",
          liftWeekKey: "2027-04-12",
          runPlan: recovering(raced),
          workouts: built.programState.workouts.map((d, i) => ({
            ...d,
            completed: i === 0,
            skipped: i > 0,
          })),
        },
        RACE
      );
      const roll = (state: ProgramState, week: number) =>
        advanceWeek(
          state,
          "intermediate",
          plus(AFTER, (week - 1) * 7),
          { weekIndex: 12 - weeks + week, totalWeeks: 13, distance: "10k" },
          { weekSchedule: built.weekSchedule }
        );
      const squat = (state: ProgramState) => {
        const ex = state.workouts
          .flatMap((d) => d.exercises)
          .find((e) => e.exerciseId === "squat")!;
        const own = built.programState.workouts
          .flatMap((d) => d.exercises)
          .find((e) => e.exerciseId === "squat")!;
        return { share: ex.weight / own.weight, sets: ex.sets, of: own.sets };
      };
      return { race, roll, save, squat };
    };

    it("a 10K three weeks after a marathon", () => {
      const { race, roll, save, squat } = booked("marathon", "10k", 3);
      expect(race.raceWeek).toBe("race");
      const first = roll(race, 1);
      expect(first.raceWeek).toBe("after");
      expect(squat(first).share).toBeCloseTo(0.5, 1);
      expect(weekAfterNextLine(first)).toBe(
        "Next week is lighter too, before your next race."
      );
      // The taper's sets, and its legs a step back.
      const second = roll(finished(first), 2);
      expect(second).toMatchObject({
        raceWeek: "taper",
        currentPhase: "deload",
        raceRun: { distance: "marathon", targetDate: RACE },
      });
      const { share, sets, of } = squat(second);
      expect(share).toBeCloseTo(0.9, 1);
      expect(share).toBeLessThan(1);
      expect(sets).toBe(Math.ceil(of / 2));
      const legDay = second.workouts.find((d) =>
        d.exercises.some(loadsTheLegs)
      );
      expect(liftSessionPurpose(second, legDay, plus(AFTER, 7))).toContain(
        "with your leg lifts a little lighter after your last race."
      );
      // A save in it keeps both, on new days too.
      for (const liftDays of [2, 3])
        expect(
          squat(save(second, plus(AFTER, 8), { liftDays })).share
        ).toBeCloseTo(share, 1);
      // Without the race to taper for, it is the marathon's second week.
      const gone = save(second, plus(AFTER, 8), {
        runMode: "freeform",
        raceGoal: undefined,
      });
      expect(gone).toMatchObject({
        raceWeek: "back",
        currentPhase: "progression",
      });
      expect(squat(gone)).toEqual({ share, sets: of - 1, of });
      // Then the next race's own weeks, and nothing of the last.
      const third = roll(finished(second), 3);
      expect(third.raceWeek).toBe("race");
      expect(third).not.toHaveProperty("raceRun");
    });

    it("a 5K two weeks after 100 km", () => {
      const { race, roll, squat } = booked("100k", "5k", 2);
      // Booked on the day: still the race just run's week.
      expect(race.raceWeek).toBe("race");
      const first = roll(race, 1);
      expect(first.raceWeek).toBe("after");
      expect(squat(first).share).toBeCloseTo(0.5, 1);
      const second = roll(finished(first), 2);
      expect(second.raceWeek).toBe("race");
      expect(squat(second).share).toBeLessThanOrEqual(0.5);
    });

    it("a 10K four weeks after a marathon has the step back in week two", () => {
      const { race, roll, squat } = booked("marathon", "10k", 4);
      const second = roll(finished(roll(race, 1)), 2);
      expect(second.raceWeek).toBe("taper");
      expect(squat(second).share).toBeCloseTo(0.9, 1);
      expect(roll(finished(second), 3)).not.toHaveProperty("raceRun");
    });

    it("books a race that Sunday as its race week, legs light", () => {
      const { race, roll, save, squat } = booked("marathon", "10k", 3);
      const now = save(roll(race, 1), AFTER, {
        raceGoal: { distance: "5k", targetDate: plus(RACE, 7) },
      });
      expect(now.raceWeek).toBe("race");
      expect(now).not.toHaveProperty("raceRun");
      expect(squat(now).share).toBeLessThanOrEqual(0.5);
      // The step back still comes, in the week after that one.
      const next = roll(finished(now), 4);
      expect(next.raceWeek).toBe("after");
      expect(squat(next).share).toBeCloseTo(0.9, 1);
    });
  });

  it("counts today once a session is done today", () => {
    // Monday's session done, then a save: Tuesday to Friday are what is
    // left, not Monday again with every session a day early.
    const built = plan({ liftDays: 4 });
    const after = weekAfter(built, "half");
    const monday: ProgramState = {
      ...after,
      workouts: after.workouts.map((d, i) => ({ ...d, completed: i === 0 })),
    };
    const saved = plan({
      liftDays: 4,
      currentDate: AFTER,
      existingState: monday,
      preserveHistory: true,
      raceGoal: { distance: "10k", targetDate: "2027-08-01" },
    });
    expect(names(saved.programState)).toEqual(names(monday));
    const light = (state: ProgramState) =>
      state.workouts.map((d) => d.exercises.map((ex) => ex.weight));
    expect(light(saved.programState)).toEqual(light(monday));
  });

  it("says why, whatever the run plan is by then", () => {
    const built = plan({ liftDays: 2, weeklyRunDays: 4 });
    const after = weekAfter(built, "marathon");
    // Skip recovery early leaves free running and no race on the run plan.
    const skipped: ProgramState = { ...after, runPlan: undefined };
    expect(legFreeLine(skipped)).toBe(
      "Nothing heavy for your legs in the five days after a marathon."
    );
    expect(weekAfterNextLine(skipped)).toBe(
      "The plan is back next week, with your leg lifts still a little lighter to start."
    );
    expect(weekAfterNextLine(weekAfter(built, "half"))).toBeNull();
  });

  it("calls a lift with no load neither heavy nor light", () => {
    const line = (weight: number, preDeloadWeight?: number) =>
      legFreeSessionLine(
        past("half"),
        {
          exercises: [
            {
              ...built.programState.workouts
                .flatMap((d) => d.exercises)
                .find(loadsTheLegs)!,
              weight,
              preDeloadWeight,
            },
          ],
        },
        // Outside the race's days, where only a light lift is explained.
        "2027-04-22"
      );
    const built = plan({ liftDays: 2 });
    expect(line(0)).toBeNull();
    expect(line(0, 0)).toBeNull();
    expect(line(30, 60)).toContain("about half weight");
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
  const window = legFreeWindow(past("half"));

  it("keeps two leg sessions off two days running", () => {
    // Five lifts from Monday: upper on the half's two days, then the legs
    // a day apart, not Wednesday and Thursday.
    const five = plan({ liftDays: 5 }).programState.workouts;
    const dates = [19, 20, 21, 22, 23].map((d) => `2027-04-${d}`);
    const days = (distance: string) =>
      afterRaceOrder(five, dates, legFreeWindow(past(distance))).order.map(
        (i) => (isLowerBodyDay(five[i]) ? "legs" : "upper")
      );
    expect(days("half")).toEqual(["upper", "upper", "legs", "upper", "legs"]);
    // All five are a marathon's days: the legs are the last two, at half
    // weight, which leaves them one more day off than keeping them apart.
    expect(days("marathon")).toEqual([
      "upper",
      "upper",
      "upper",
      "legs",
      "legs",
    ]);
  });

  it("puts two leg days in a row at these counts and no others", () => {
    // Every count a race plan takes, sore or not, after a race on the Saturday
    // or the Sunday, whichever session race week did. No plan's own week does
    // it: it is the cost of keeping leg days off the race's days, or as late
    // in them as they go. The owner signs the week after a race (Pgm9), so a
    // count that joins or leaves this list changes one he has signed.
    const found = new Set<string>();
    const inARow = (week: WorkoutDay[], dates: string[]) =>
      week.some(
        (day, i) =>
          i > 0 &&
          isLowerBodyDay(day) &&
          isLowerBodyDay(week[i - 1]) &&
          plus(dates[i - 1], 1) === dates[i]
      );
    for (const injuries of [[], ["knee"], ["lower_back"]])
      for (let lifts = 2; lifts <= 6; lifts++)
        for (let runs = MIN_RACE_RUN_DAYS; runs <= 7; runs++) {
          const built = plan({
            liftDays: lifts,
            weeklyRunDays: runs,
            injuries,
          });
          const dates = liftDatesOf(AFTER, built.weekSchedule);
          const label = `${lifts} lifts, ${runs} runs`;
          expect(inARow(built.programState.workouts, dates), label).toBe(false);
          for (const distance of ["half", "marathon"])
            for (const [day, targetDate] of [
              ["Saturday", "2027-04-17"],
              ["Sunday", RACE],
            ])
              for (let leading = 0; leading < lifts; leading++) {
                const week = weekAfter(built, distance, {
                  targetDate,
                  leading,
                });
                if (inARow(week.workouts, dates))
                  found.add(`${label}, ${distance} on ${day}`);
              }
        }
    expect([...found].sort()).toEqual([
      // Mon, Tue, Thu and Fri lift: at the plan's weights after a half, and
      // about half of them after a marathon.
      "4 lifts, 2 runs, half on Sunday",
      "4 lifts, 2 runs, marathon on Sunday",
      // Past a marathon's five days, a step back.
      "5 lifts, 2 runs, marathon on Saturday",
      // Every lift is on one of the five days, so at about half weight.
      ...[3, 4, 5, 6, 7].map((n) => `5 lifts, ${n} runs, marathon on Sunday`),
      // Friday and Saturday, past the five days, a step back.
      ...[2, 3, 4, 5, 6, 7].map(
        (n) => `6 lifts, ${n} runs, marathon on Saturday`
      ),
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
